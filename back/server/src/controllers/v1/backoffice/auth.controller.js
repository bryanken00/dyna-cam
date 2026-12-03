import express from "express";

import { csrfProtection, csrfTokenHandler } from "../../../middlewares/csrf.middleware.js";
import { noIdempotencyCache } from "../../../middlewares/idempotency.middleware.js";
import { requirePlatformAdmin } from "../../../middlewares/platformAuth.middleware.js";
import { authLimiter } from "../../../middlewares/rateLimiter.js";
import APIError, { ERROR_CODES } from "../../../utils/APIError.js";
import { catchAsync, validateBody } from "../../../utils/catchAsync.js";
import { decryptSecret, encryptSecret } from "../../../utils/crypto/secretBox.js";
import { getCurrentTimestampLocal, toTimestampLocal } from "../../../utils/dateUtils.js";
import {
  compareDummyPassword,
  comparePassword,
  hashPassword,
} from "../../../utils/hashing/argonHash.js";
import {
  clearSignInTries,
  SLOW_DOWN_MESSAGE,
  takeSignInTry,
  takeUnknownTry,
} from "../../../utils/loginLockout.js";
import { passwordProblem } from "../../../utils/passwordPolicy.js";
import { recordPlatformAudit } from "../../../utils/platformAudit.js";
import {
  platformChallenge,
  platformTokenPair,
  verifyPlatformToken,
} from "../../../utils/platformTokens.js";
import {
  clearRefreshCookie,
  readRefreshCookie,
  refreshTokenInfo,
  setRefreshCookie,
} from "../../../utils/refreshCookie.js";
import {
  hashRecoveryCode,
  looksLikeTotp,
  newRecoveryCodes,
  newTotpSecret,
  otpauthUri,
  verifyTotp,
} from "../../../utils/totp.js";
import { changePasswordSchema, loginSchema } from "../../../validators/auth.validator.js";
import { totpCodeSchema, totpSignInSchema } from "../../../validators/backoffice.validator.js";

/**
 * PLAN-008 phase B: the back office's sign-in — DGSports' super admins
 * (`platform_admins`), separate from staff sign-in (/api/v1/admin/auth): per-IP rate
 * limit, Argon2, rotating refresh tokens with reuse detection, and a temporary password
 * that must be changed before anything else (requirePlatformPasswordChanged).
 *
 * CR-056:
 *   - Two steps. POST /login checks the password and answers with a 5-minute
 *     `challenge` (no tokens): `totpRequired` → POST /totp { challenge, code } with the
 *     6-digit code from the authenticator app, or one of the 10 one-time recovery codes;
 *     `setupRequired` (the first sign-in since CR-056, or after another super admin
 *     reset it) → the reply also carries the new secret and its otpauth link (the QR
 *     code) → POST /totp/setup { challenge, code } confirms it and returns the session
 *     with the recovery codes, shown once (stored only as SHA-256 hashes; the secret is
 *     encrypted with utils/crypto/secretBox.js).
 *   - A wrong password, a wrong code, an unknown email and a deactivated account get one
 *     reply each and slow down on one schedule (utils/loginLockout.js); no lock.
 *   - The refresh token lives only in an HttpOnly cookie (utils/refreshCookie.js).
 *
 *   POST /login               { email, password } → { totpRequired, setupRequired, challenge, setup? }
 *   POST /totp                { challenge, code } → session { token, accessToken, admin }
 *   POST /totp/setup          { challenge, code } → session + { recoveryCodes }
 *   POST /refresh             (cookie) → a new access token; the cookie is rotated
 *   POST /logout              (cookie) → that session ends; the cookie is cleared
 *   GET  /me                  the admin, with { totpEnabled, recoveryCodesLeft }
 *   PUT  /me/password         { currentPassword, newPassword } → a new session
 *   POST /me/recovery-codes   { code } → { recoveryCodes } (the old ones stop working)
 */
const router = express.Router();

/** The admin as the back office shows it. */
const adminView = (a) => ({
  platformAdminId: a.platformAdminId,
  firstName: a.firstName,
  lastName: a.lastName,
  email: a.email,
  mustChangePassword: Boolean(a.mustChangePassword),
});

/** Sign a token pair, record its refresh token (Manila local) and put it in its cookie. */
const issueSession = async (db, platformAdminId, res) => {
  const { accessToken, refreshToken } = platformTokenPair(platformAdminId);
  const now = getCurrentTimestampLocal();
  await db.query(
    `INSERT INTO platform_admin_refresh_tokens (jti, platformAdminId, expiresAt, dateCreated, dateUpdated)
     VALUES (?, ?, ?, ?, ?)`,
    [refreshToken.jti, platformAdminId, toTimestampLocal(refreshToken.expiresAt), now, now]
  );
  setRefreshCookie(res, "backoffice", refreshToken);
  return {
    token: accessToken.token,
    accessToken: { token: accessToken.token, expiresAt: accessToken.expiresAt },
    refreshToken: refreshTokenInfo(refreshToken),
  };
};

const invalidCredentials = () =>
  new APIError("Invalid email or password", 401, ERROR_CODES.INVALID_CREDENTIALS);

const slowDown = (res, seconds) => {
  res.set("Retry-After", String(seconds));
  return new APIError(SLOW_DOWN_MESSAGE(seconds), 429, ERROR_CODES.LOGIN_SLOW_DOWN);
};

const signInAgain = () => new APIError("Sign in again", 401, ERROR_CODES.TOKEN_INVALID);

const wrongCode = () =>
  new APIError(
    "That code isn't right. Enter the newest code from your authenticator app, or a recovery code.",
    401,
    ERROR_CODES.TOTP_INVALID
  );

const ADMIN_COLUMNS = `platformAdminId, firstName, lastName, email, password, status, mustChangePassword,
  failedLoginAttempts, lockedUntil, totpSecret, totpEnabledAt, totpLastStep`;

/** The challenge's admin (Active), or a 401 "Sign in again". */
const challengedAdmin = async (db, challenge, purpose) => {
  let decoded;
  try {
    decoded = verifyPlatformToken(challenge, purpose);
  } catch {
    throw signInAgain();
  }
  const rows = await db.query(
    `SELECT ${ADMIN_COLUMNS} FROM platform_admins
     WHERE platformAdminId = ? AND status = 'Active' LIMIT 1`,
    [decoded.sub]
  );
  if (rows.length === 0) throw signInAgain();
  return rows[0];
};

/**
 * Accept a 6-digit code once: the step is stored only if it's newer than the last
 * one used, so the same code (or an older one) never signs in twice.
 * @returns {Promise<boolean>}
 */
const acceptTotp = async (db, admin, code) => {
  const secret = decryptSecret(admin.totpSecret);
  if (!secret) return false;
  const step = verifyTotp(secret, code, { lastStep: admin.totpLastStep });
  if (step === null) return false;
  const result = await db.query(
    `UPDATE platform_admins SET totpLastStep = ?
     WHERE platformAdminId = ? AND (totpLastStep IS NULL OR totpLastStep < ?)`,
    [step, admin.platformAdminId, step]
  );
  return result.affectedRows > 0;
};

/** Replace the admin's recovery codes (inside a transaction) → the new codes, shown once. */
const replaceRecoveryCodes = async (conn, platformAdminId, now) => {
  await conn.execute(
    `UPDATE platform_admin_recovery_codes SET status = 'Deleted', dateUpdated = ?
     WHERE platformAdminId = ? AND status = 'Active'`,
    [now, platformAdminId]
  );
  const codes = newRecoveryCodes();
  for (const code of codes) {
    const [uuidRow] = await conn.execute(`SELECT UUID() AS id`);
    await conn.execute(
      `INSERT INTO platform_admin_recovery_codes
         (recoveryCodeId, platformAdminId, codeHash, status, dateCreated, dateUpdated)
       VALUES (?, ?, ?, 'Active', ?, ?)`,
      [uuidRow[0].id, platformAdminId, hashRecoveryCode(code), now, now]
    );
  }
  return codes;
};

const recoveryCodesLeft = async (db, platformAdminId) => {
  const [row] = await db.query(
    `SELECT COUNT(*) AS n FROM platform_admin_recovery_codes
     WHERE platformAdminId = ? AND status = 'Active' AND usedAt IS NULL`,
    [platformAdminId]
  );
  return Number(row?.n || 0);
};

/** The password was right and the second step too: the session (and the audit row). */
const finishSignIn = async (req, res, admin, description = "Signed in") => {
  await clearSignInTries(req.db, "platform_admins", admin.platformAdminId);
  const session = await issueSession(req.db, admin.platformAdminId, res);
  await recordPlatformAudit(req, {
    action: "LOGIN",
    platformAdminId: admin.platformAdminId,
    description,
  });
  noIdempotencyCache(res);
  return session;
};

/** GET /csrf-token — the token the back office sends on POST/PUT (as staff sign-in). */
router.get("/csrf-token", authLimiter, csrfTokenHandler);

/** POST /login — { email, password } → the second step's challenge (never tokens). */
router.post(
  "/login",
  authLimiter,
  csrfProtection,
  validateBody(loginSchema),
  catchAsync(async (req, res) => {
    const email = req.body.email.trim().toLowerCase();
    const rows = await req.db.query(
      `SELECT ${ADMIN_COLUMNS} FROM platform_admins
       WHERE email = ? AND status != 'Deleted'
       LIMIT 1`,
      [email]
    );
    if (rows.length === 0) {
      const wait = takeUnknownTry("backoffice", email);
      if (wait) throw slowDown(res, wait);
      await compareDummyPassword(req.body.password);
      await recordPlatformAudit(req, {
        action: "LOGIN_FAILED",
        platformAdminId: null,
        description: "Sign-in with an unknown email",
        metadata: { email },
      });
      throw invalidCredentials();
    }
    const admin = rows[0];

    // Counted before the check (and not cleared until the second step succeeds, so
    // knowing the password doesn't make guessing the code any faster)
    const wait = await takeSignInTry(req.db, "platform_admins", admin.platformAdminId);
    if (wait) throw slowDown(res, wait);

    const valid = await comparePassword(req.body.password, admin.password);
    if (!valid || admin.status !== "Active") {
      await recordPlatformAudit(req, {
        action: "LOGIN_FAILED",
        platformAdminId: admin.platformAdminId,
        description: valid ? "Sign-in to a deactivated account" : "Wrong password",
      });
      throw invalidCredentials();
    }

    noIdempotencyCache(res);
    if (admin.totpEnabledAt) {
      return res.sendSuccess("Enter the code from your authenticator app", {
        totpRequired: true,
        setupRequired: false,
        challenge: platformChallenge(admin.platformAdminId, "totp").token,
      });
    }

    // First sign-in since CR-056 (or after a reset): set up an authenticator. The
    // secret waits unconfirmed (it signs nobody in) until a code from it comes back.
    let secret = decryptSecret(admin.totpSecret);
    if (!secret) {
      secret = newTotpSecret();
      await req.db.query(
        `UPDATE platform_admins SET totpSecret = ?, totpLastStep = NULL, dateUpdated = ?
         WHERE platformAdminId = ? AND totpEnabledAt IS NULL`,
        [encryptSecret(secret), getCurrentTimestampLocal(), admin.platformAdminId]
      );
    }
    return res.sendSuccess("Set up your authenticator app", {
      totpRequired: true,
      setupRequired: true,
      challenge: platformChallenge(admin.platformAdminId, "totp-setup").token,
      setup: { secret, otpauthUri: otpauthUri({ secret, account: admin.email }) },
    });
  })
);

/** POST /totp — { challenge, code }: a 6-digit code, or a recovery code (once). */
router.post(
  "/totp",
  authLimiter,
  csrfProtection,
  validateBody(totpSignInSchema),
  catchAsync(async (req, res) => {
    const admin = await challengedAdmin(req.db, req.body.challenge, "totp");
    if (!admin.totpEnabledAt) throw signInAgain();

    const wait = await takeSignInTry(req.db, "platform_admins", admin.platformAdminId);
    if (wait) throw slowDown(res, wait);

    const { code } = req.body;
    let viaRecovery = false;
    let ok = false;
    if (looksLikeTotp(code)) {
      ok = await acceptTotp(req.db, admin, code);
    } else {
      const now = getCurrentTimestampLocal();
      const used = await req.db.query(
        `UPDATE platform_admin_recovery_codes SET usedAt = ?, dateUpdated = ?
         WHERE platformAdminId = ? AND codeHash = ? AND status = 'Active' AND usedAt IS NULL`,
        [now, now, admin.platformAdminId, hashRecoveryCode(code)]
      );
      ok = used.affectedRows > 0;
      viaRecovery = ok;
    }

    if (!ok) {
      await recordPlatformAudit(req, {
        action: "TOTP_FAILED",
        platformAdminId: admin.platformAdminId,
        description: looksLikeTotp(code) ? "Wrong authenticator code" : "Wrong recovery code",
      });
      throw wrongCode();
    }

    if (viaRecovery) {
      await recordPlatformAudit(req, {
        action: "RECOVERY_CODE_USED",
        platformAdminId: admin.platformAdminId,
        description: "Signed in with a recovery code",
      });
    }
    const session = await finishSignIn(
      req,
      res,
      admin,
      viaRecovery ? "Signed in with a recovery code" : "Signed in"
    );
    return res.sendSuccess("Signed in", {
      ...session,
      admin: adminView(admin),
      recoveryCodesLeft: await recoveryCodesLeft(req.db, admin.platformAdminId),
    });
  })
);

/**
 * POST /totp/setup — { challenge, code }: the first code from the new authenticator
 * turns it on, and the 10 recovery codes come back (only this once).
 */
router.post(
  "/totp/setup",
  authLimiter,
  csrfProtection,
  validateBody(totpSignInSchema),
  catchAsync(async (req, res) => {
    const admin = await challengedAdmin(req.db, req.body.challenge, "totp-setup");
    if (admin.totpEnabledAt || !admin.totpSecret) throw signInAgain();

    const wait = await takeSignInTry(req.db, "platform_admins", admin.platformAdminId);
    if (wait) throw slowDown(res, wait);

    const secret = decryptSecret(admin.totpSecret);
    const step = secret ? verifyTotp(secret, req.body.code) : null;
    if (step === null) {
      await recordPlatformAudit(req, {
        action: "TOTP_FAILED",
        platformAdminId: admin.platformAdminId,
        description: "Wrong code while setting up the authenticator",
      });
      throw wrongCode();
    }

    const now = getCurrentTimestampLocal();
    let conn;
    let recoveryCodes;
    try {
      conn = await req.db.beginTransaction();
      const [result] = await conn.execute(
        `UPDATE platform_admins SET totpEnabledAt = ?, totpLastStep = ?, dateUpdated = ?
         WHERE platformAdminId = ? AND totpEnabledAt IS NULL AND totpSecret = ?`,
        [now, step, now, admin.platformAdminId, admin.totpSecret]
      );
      if (result.affectedRows === 0) {
        await req.db.rollback(conn);
        throw signInAgain();
      }
      recoveryCodes = await replaceRecoveryCodes(conn, admin.platformAdminId, now);
      await req.db.commit(conn);
    } catch (err) {
      if (conn && !(err instanceof APIError)) await req.db.rollback(conn);
      throw err;
    }

    await recordPlatformAudit(req, {
      action: "TOTP_SETUP",
      platformAdminId: admin.platformAdminId,
      description: "Set up the authenticator app (10 recovery codes made)",
    });
    const session = await finishSignIn(req, res, admin);
    return res.sendSuccess("Authenticator set up", {
      ...session,
      admin: adminView(admin),
      recoveryCodes,
    });
  })
);

/** POST /refresh — the cookie's refresh token → a new pair (rotation; a reused one ends every session). */
router.post(
  "/refresh",
  authLimiter,
  csrfProtection,
  catchAsync(async (req, res) => {
    try {
      let decoded;
      try {
        decoded = verifyPlatformToken(readRefreshCookie(req, "backoffice"), "refresh");
      } catch {
        throw new APIError("Invalid or expired refresh token", 401, ERROR_CODES.TOKEN_INVALID);
      }

      const now = getCurrentTimestampLocal();
      let conn;
      let platformAdminId;
      try {
        conn = await req.db.beginTransaction();
        const [rows] = await conn.execute(
          `SELECT t.jti, t.platformAdminId, t.expiresAt, t.revokedAt, a.status, a.totpEnabledAt
           FROM platform_admin_refresh_tokens t
           INNER JOIN platform_admins a ON a.platformAdminId = t.platformAdminId
           WHERE t.jti = ?
           LIMIT 1 FOR UPDATE`,
          [decoded.jti]
        );
        const stored = rows[0];
        if (!stored || stored.platformAdminId !== decoded.sub) {
          await req.db.rollback(conn);
          throw new APIError("Invalid or expired refresh token", 401, ERROR_CODES.TOKEN_INVALID);
        }
        // Reuse of a rotated token: it leaked — end every session of this admin
        if (stored.revokedAt) {
          await conn.execute(
            `UPDATE platform_admin_refresh_tokens SET revokedAt = ?, dateUpdated = ?
             WHERE platformAdminId = ? AND revokedAt IS NULL`,
            [now, now, stored.platformAdminId]
          );
          await req.db.commit(conn);
          throw new APIError("Invalid or expired refresh token", 401, ERROR_CODES.TOKEN_INVALID);
        }
        // CR-056: no session outlives an authenticator reset
        if (stored.expiresAt <= now || stored.status !== "Active" || !stored.totpEnabledAt) {
          await req.db.rollback(conn);
          throw new APIError("Invalid or expired refresh token", 401, ERROR_CODES.TOKEN_INVALID);
        }
        await conn.execute(
          `UPDATE platform_admin_refresh_tokens SET revokedAt = ?, dateUpdated = ? WHERE jti = ?`,
          [now, now, stored.jti]
        );
        await req.db.commit(conn);
        platformAdminId = stored.platformAdminId;
      } catch (err) {
        if (conn && !(err instanceof APIError)) await req.db.rollback(conn);
        throw err;
      }

      const session = await issueSession(req.db, platformAdminId, res);
      noIdempotencyCache(res);
      return res.sendSuccess("Session refreshed", session);
    } catch (err) {
      if (err instanceof APIError && err.status === 401) clearRefreshCookie(res, "backoffice");
      throw err;
    }
  })
);

/** POST /logout — the cookie's session ends; the cookie is cleared either way. */
router.post(
  "/logout",
  csrfProtection,
  catchAsync(async (req, res) => {
    const refreshToken = readRefreshCookie(req, "backoffice");
    clearRefreshCookie(res, "backoffice");
    if (refreshToken) {
      try {
        const decoded = verifyPlatformToken(refreshToken, "refresh");
        const now = getCurrentTimestampLocal();
        await req.db.query(
          `UPDATE platform_admin_refresh_tokens SET revokedAt = ?, dateUpdated = ?
           WHERE jti = ? AND revokedAt IS NULL`,
          [now, now, decoded.jti]
        );
        await recordPlatformAudit(req, {
          action: "LOGOUT",
          platformAdminId: decoded.sub,
          description: "Signed out",
        });
      } catch {
        // An invalid or expired token is already no session
      }
    }
    return res.sendSuccess("Signed out");
  })
);

/** GET /me — the signed-in admin (works while a password change is pending). */
router.get(
  "/me",
  requirePlatformAdmin,
  catchAsync(async (req, res) => {
    const { platformAdminId } = req.platformAdmin;
    const [row] = await req.db.query(
      `SELECT totpEnabledAt FROM platform_admins WHERE platformAdminId = ? LIMIT 1`,
      [platformAdminId]
    );
    return res.sendSuccess("Me", {
      admin: {
        ...adminView(req.platformAdmin),
        totpEnabled: Boolean(row?.totpEnabledAt),
        totpEnabledAt: row?.totpEnabledAt || null,
        recoveryCodesLeft: await recoveryCodesLeft(req.db, platformAdminId),
      },
    });
  })
);

/**
 * PUT /me/password — { currentPassword, newPassword }. Ends every session, then
 * starts a new one for this device (its cookie set, the access token returned).
 */
router.put(
  "/me/password",
  authLimiter, // BUG-043: guessing the current password is limited like sign-in
  requirePlatformAdmin,
  csrfProtection,
  validateBody(changePasswordSchema),
  catchAsync(async (req, res) => {
    const { platformAdminId, email } = req.platformAdmin;
    const { currentPassword, newPassword } = req.body;
    const rows = await req.db.query(
      `SELECT platformAdminId, password FROM platform_admins
       WHERE platformAdminId = ? AND status = 'Active' LIMIT 1`,
      [platformAdminId]
    );
    if (rows.length === 0) {
      throw new APIError("Current password is incorrect", 401, ERROR_CODES.INVALID_CREDENTIALS);
    }
    // BUG-043: a wrong current password counts like one at sign-in (CR-056: a wait, no lock)
    const wait = await takeSignInTry(req.db, "platform_admins", platformAdminId);
    if (wait) throw slowDown(res, wait);
    if (!(await comparePassword(currentPassword, rows[0].password))) {
      await recordPlatformAudit(req, {
        action: "PASSWORD_CHANGE_FAILED",
        description: "Wrong current password on a password change",
      });
      throw new APIError("Current password is incorrect", 401, ERROR_CODES.INVALID_CREDENTIALS);
    }
    await clearSignInTries(req.db, "platform_admins", platformAdminId);
    if (newPassword === currentPassword) {
      throw new APIError(
        "New password must be different from the current password",
        400,
        ERROR_CODES.VALIDATION_FAILED
      );
    }
    const problem = passwordProblem(newPassword, { email });
    if (problem) throw new APIError(problem, 400, ERROR_CODES.VALIDATION_FAILED);

    const now = getCurrentTimestampLocal();
    await req.db.query(
      `UPDATE platform_admins
       SET password = ?, mustChangePassword = 0, failedLoginAttempts = 0, lockedUntil = NULL,
           dateUpdated = ?
       WHERE platformAdminId = ?`,
      [await hashPassword(newPassword), now, platformAdminId]
    );
    await req.db.query(
      `UPDATE platform_admin_refresh_tokens SET revokedAt = ?, dateUpdated = ?
       WHERE platformAdminId = ? AND revokedAt IS NULL`,
      [now, now, platformAdminId]
    );
    const session = await issueSession(req.db, platformAdminId, res);
    await recordPlatformAudit(req, {
      action: "PASSWORD_CHANGE",
      description: req.platformAdmin.mustChangePassword
        ? "Chose a password (first sign-in)"
        : "Changed the password",
    });
    noIdempotencyCache(res);
    return res.sendSuccess("Password changed", {
      ...session,
      admin: adminView({ ...req.platformAdmin, mustChangePassword: false }),
    });
  })
);

/**
 * POST /me/recovery-codes — { code } (from the authenticator) → 10 new recovery codes,
 * shown once; the old ones stop working.
 */
router.post(
  "/me/recovery-codes",
  authLimiter,
  requirePlatformAdmin,
  csrfProtection,
  validateBody(totpCodeSchema),
  catchAsync(async (req, res) => {
    const { platformAdminId } = req.platformAdmin;
    const rows = await req.db.query(
      `SELECT ${ADMIN_COLUMNS} FROM platform_admins
       WHERE platformAdminId = ? AND status = 'Active' LIMIT 1`,
      [platformAdminId]
    );
    const admin = rows[0];
    if (!admin?.totpEnabledAt) {
      throw new APIError("Set up your authenticator app first", 409, ERROR_CODES.INVALID_STATUS);
    }
    const wait = await takeSignInTry(req.db, "platform_admins", platformAdminId);
    if (wait) throw slowDown(res, wait);
    if (!(await acceptTotp(req.db, admin, req.body.code))) {
      await recordPlatformAudit(req, {
        action: "TOTP_FAILED",
        description: "Wrong authenticator code for new recovery codes",
      });
      throw wrongCode();
    }
    await clearSignInTries(req.db, "platform_admins", platformAdminId);

    const now = getCurrentTimestampLocal();
    let conn;
    let recoveryCodes;
    try {
      conn = await req.db.beginTransaction();
      recoveryCodes = await replaceRecoveryCodes(conn, platformAdminId, now);
      await req.db.commit(conn);
    } catch (err) {
      if (conn) await req.db.rollback(conn);
      throw err;
    }
    await recordPlatformAudit(req, {
      action: "RECOVERY_CODES_REGENERATE",
      description: "Made new recovery codes (the old ones stopped working)",
    });
    noIdempotencyCache(res);
    return res.sendSuccess("New recovery codes", { recoveryCodes });
  })
);

export default router;
