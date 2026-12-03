// CR-056 — account security: refresh tokens in HttpOnly cookies, a neutral reply
// for an email used at another company, super admins' authenticator (TOTP) with
// recovery codes and a reset by another super admin, and a suspended company whose
// recorder boxes and devices finish what's running but start nothing new.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { gameJobs } from "./helpers/gameUpload.js";
import { OWNER_PASSWORD, startTestApp } from "./helpers/testApp.js";

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const ALL_DAY = EVERY_DAY.map((dayOfWeek) => ({ dayOfWeek, opensAt: "00:00", closesAt: "24:00" }));

describe("account security (CR-056)", () => {
  let ctx;
  let su;
  let totp;

  const bo = (method, url, body, token = su.token) =>
    ctx.api(method, `/backoffice${url}`, { token, body });
  const boLogin = (email, password) =>
    ctx.api("POST", "/backoffice/auth/login", { body: { email, password } });
  const platformAdmin = async (email) =>
    (
      await ctx.sql.query(
        `SELECT platformAdminId, totpSecret, totpEnabledAt, totpLastStep, failedLoginAttempts
         FROM platform_admins WHERE email = ?`,
        [email]
      )
    )[0][0];

  before(async () => {
    ctx = await startTestApp({
      env: { RATE_LIMIT_PUBLIC_CHECKIN_POINTS: "1000", PAIR_MAX_FAILURES: "1000" },
    });
    totp = await ctx.importFromBack("server/src/utils/totp.js");
    su = await ctx.superAdmin();
  });
  after(() => ctx?.stop());

  describe("staff refresh cookie", () => {
    it("is HttpOnly, sent only to the sign-in routes, and never in the reply's body", async () => {
      const owner = await ctx.owner();
      const res = await ctx.api("POST", "/admin/auth/login", {
        body: { email: owner.email, password: OWNER_PASSWORD },
      });
      assert.equal(res.status, 200);
      assert.equal(res.data.refreshToken.token, undefined);
      assert.ok(res.data.refreshToken.expiresAt);
      const { attributes } = res.cookies.dgs_staff_refresh;
      assert.match(attributes, /HttpOnly/i);
      assert.match(attributes, /Path=\/api\/v1\/admin\/auth/);
      assert.match(attributes, /SameSite=Strict/i);
      assert.doesNotMatch(attributes, /Secure/i, "not over plain http in tests");
      assert.ok(!JSON.stringify(res.body).includes(ctx.refreshCookieOf(res)));
    });

    it("refreshes by the cookie only — a token in the body is ignored", async () => {
      const owner = await ctx.owner();
      const session = await ctx.login(owner.email, OWNER_PASSWORD);
      const inBody = await ctx.api("POST", "/admin/auth/refresh", {
        body: { refreshToken: session.refreshToken },
      });
      assert.equal(inBody.status, 401);
      const byCookie = await ctx.api("POST", "/admin/auth/refresh", {
        cookies: ctx.refreshCookie(session.refreshToken),
      });
      assert.equal(byCookie.status, 200, JSON.stringify(byCookie.body));
      assert.ok(byCookie.data.token);
      const rotated = ctx.refreshCookieOf(byCookie);
      assert.ok(rotated && rotated !== session.refreshToken);

      const out = await ctx.api("POST", "/admin/auth/logout", {
        token: byCookie.data.token,
        cookies: ctx.refreshCookie(rotated),
      });
      assert.equal(out.status, 200);
      assert.equal(out.cookies.dgs_staff_refresh?.value, "", "sign-out clears the cookie");
      const ended = await ctx.api("POST", "/admin/auth/refresh", {
        cookies: ctx.refreshCookie(rotated),
      });
      assert.equal(ended.status, 401);
    });
  });

  describe("an email used at another company", () => {
    it("gets a neutral answer, and nothing is made", async () => {
      const owner = await ctx.owner();
      const other = await ctx.createCompany("Elsewhere Courts");
      const [[role]] = await ctx.sql.query(
        `SELECT r.roleId FROM roles r
         JOIN users u ON u.companyId = r.companyId
         WHERE u.accountId = ? AND r.roleName != 'Owner' AND r.status = 'Active' LIMIT 1`,
        [owner.user.accountId]
      );
      const roleId =
        role?.roleId ||
        (await ctx.api("POST", "/admin/roles", { token: owner.token, body: { roleName: "Desk" } }))
          .data.roleId;
      const [[before]] = await ctx.sql.query(`SELECT COUNT(*) AS n FROM users`);

      const taken = await ctx.api("POST", "/admin/users", {
        token: owner.token,
        body: {
          firstName: "Some",
          lastName: "One",
          email: other.owner.email,
          password: "Fresh-Start-Passw0rd-1",
          roleId,
        },
      });
      assert.equal(taken.status, 409);
      assert.equal(taken.body.message, "This email can't be used — ask the person for another.");
      assert.doesNotMatch(taken.body.message, /exists|company/i);

      const [[afterCount]] = await ctx.sql.query(`SELECT COUNT(*) AS n FROM users`);
      assert.equal(afterCount.n, before.n);

      // In the same company it still says so plainly
      const mine = await ctx.createStaff("Desk Mate");
      const again = await ctx.api("POST", "/admin/users", {
        token: owner.token,
        body: {
          firstName: "Desk",
          lastName: "Mate",
          email: mine.email,
          password: "Fresh-Start-Passw0rd-2",
          roleId,
        },
      });
      assert.equal(again.status, 409);
      assert.match(again.body.message, /already exists/);
    });
  });

  describe("super admins' authenticator", () => {
    let pat; // a second super admin, set up with an authenticator
    const PAT_PASSWORD = "Pat-Chosen-Passw0rd-9";

    before(async () => {
      const added = await bo("POST", "/admins", {
        firstName: "Pat",
        lastName: "Second",
        email: "pat-2fa@dgsports.test",
      });
      assert.equal(added.status, 201, JSON.stringify(added.body));
      const first = await ctx.signInSuperAdmin("pat-2fa@dgsports.test", added.data.temporaryPassword);
      const changed = await bo(
        "PUT",
        "/auth/me/password",
        { currentPassword: added.data.temporaryPassword, newPassword: PAT_PASSWORD },
        first.token
      );
      assert.equal(changed.status, 200, JSON.stringify(changed.body));
      pat = {
        platformAdminId: added.data.platformAdminId,
        email: "pat-2fa@dgsports.test",
        recoveryCodes: first.recoveryCodes,
        token: changed.data.token,
        refreshToken: ctx.refreshCookieOf(changed, "backoffice"),
      };
      assert.equal(pat.recoveryCodes.length, 10);
    });

    it("stores the secret encrypted and the recovery codes only as hashes", async () => {
      const row = await platformAdmin(pat.email);
      const secret = ctx.totpSecrets.get(pat.email);
      assert.ok(row.totpEnabledAt);
      assert.ok(row.totpSecret && !row.totpSecret.includes(secret));
      const [codes] = await ctx.sql.query(
        `SELECT codeHash FROM platform_admin_recovery_codes
         WHERE platformAdminId = ? AND status = 'Active'`,
        [row.platformAdminId]
      );
      assert.equal(codes.length, 10);
      const text = JSON.stringify(codes);
      for (const code of pat.recoveryCodes) assert.ok(!text.includes(code));
    });

    it("signs nobody in without the code; a wrong code is refused and counted", async () => {
      const first = await boLogin(pat.email, PAT_PASSWORD);
      assert.equal(first.status, 200);
      assert.equal(first.data.setupRequired, false);
      assert.equal(first.data.setup, undefined, "the secret is shown only while setting up");
      assert.equal(first.data.token, undefined);

      const noCode = await ctx.api("POST", "/backoffice/auth/totp", {
        body: { challenge: first.data.challenge },
      });
      assert.equal(noCode.status, 400);

      const counted = (await platformAdmin(pat.email)).failedLoginAttempts;
      const right = totp.totpCode(ctx.totpSecrets.get(pat.email));
      const wrongCode = String((Number(right) + 500_000) % 1_000_000).padStart(6, "0");
      const wrong = await ctx.api("POST", "/backoffice/auth/totp", {
        body: { challenge: first.data.challenge, code: wrongCode },
      });
      assert.equal(wrong.status, 401);
      assert.equal(wrong.body.code, "TOTP_INVALID");
      assert.equal(ctx.refreshCookieOf(wrong, "backoffice"), undefined);
      assert.equal((await platformAdmin(pat.email)).failedLoginAttempts, counted + 1);
      const failed = await bo("GET", `/activity?action=TOTP_FAILED&platformAdminId=${pat.platformAdminId}`);
      assert.equal(failed.data.activity.length, 1);

      // The challenge isn't a session, nor is a staff token's route open to it
      assert.equal((await bo("GET", "/companies", undefined, first.data.challenge)).status, 401);
      await ctx.sql.query(
        `UPDATE platform_admins SET failedLoginAttempts = 0, lockedUntil = NULL WHERE email = ?`,
        [pat.email]
      );
    });

    it("takes each code once", async () => {
      const first = await boLogin(pat.email, PAT_PASSWORD);
      await ctx.sql.query(`UPDATE platform_admins SET totpLastStep = NULL WHERE email = ?`, [
        pat.email,
      ]);
      const code = totp.totpCode(ctx.totpSecrets.get(pat.email));
      const ok = await ctx.api("POST", "/backoffice/auth/totp", {
        body: { challenge: first.data.challenge, code },
      });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      assert.ok(ok.data.token);
      assert.ok(ctx.refreshCookieOf(ok, "backoffice"));

      const second = await boLogin(pat.email, PAT_PASSWORD);
      const replay = await ctx.api("POST", "/backoffice/auth/totp", {
        body: { challenge: second.data.challenge, code },
      });
      assert.equal(replay.status, 401, "the same code a second time");
      await ctx.sql.query(
        `UPDATE platform_admins SET failedLoginAttempts = 0, lockedUntil = NULL WHERE email = ?`,
        [pat.email]
      );
    });

    it("takes a recovery code once, and says how many are left", async () => {
      const [code] = pat.recoveryCodes;
      const first = await boLogin(pat.email, PAT_PASSWORD);
      const used = await ctx.api("POST", "/backoffice/auth/totp", {
        body: { challenge: first.data.challenge, code: code.toLowerCase() },
      });
      assert.equal(used.status, 200, JSON.stringify(used.body));
      assert.equal(used.data.recoveryCodesLeft, 9);
      const activity = await bo(
        "GET",
        `/activity?action=RECOVERY_CODE_USED&platformAdminId=${pat.platformAdminId}`
      );
      assert.equal(activity.data.activity.length, 1);
      assert.ok(!JSON.stringify(activity.data).includes(code));

      const again = await boLogin(pat.email, PAT_PASSWORD);
      const reused = await ctx.api("POST", "/backoffice/auth/totp", {
        body: { challenge: again.data.challenge, code },
      });
      assert.equal(reused.status, 401);
      await ctx.sql.query(
        `UPDATE platform_admins SET failedLoginAttempts = 0, lockedUntil = NULL WHERE email = ?`,
        [pat.email]
      );
    });

    it("makes new recovery codes only with a code from the app", async () => {
      const me = await bo("GET", "/auth/me", undefined, pat.token);
      assert.equal(me.status, 200);
      assert.equal(me.data.admin.totpEnabled, true);
      assert.equal(me.data.admin.recoveryCodesLeft, 9);

      const refused = await bo("POST", "/auth/me/recovery-codes", { code: "000000" }, pat.token);
      assert.equal(refused.status, 401);
      await ctx.sql.query(`UPDATE platform_admins SET totpLastStep = NULL WHERE email = ?`, [
        pat.email,
      ]);
      const made = await bo(
        "POST",
        "/auth/me/recovery-codes",
        { code: totp.totpCode(ctx.totpSecrets.get(pat.email)) },
        pat.token
      );
      assert.equal(made.status, 200, JSON.stringify(made.body));
      assert.equal(made.data.recoveryCodes.length, 10);
      assert.ok(!made.data.recoveryCodes.includes(pat.recoveryCodes[1]), "all new");
      pat.recoveryCodes = made.data.recoveryCodes;
    });

    it("lets another super admin reset it — never your own — and the reset is audited", async () => {
      const self = await bo("POST", `/admins/${su.admin.platformAdminId}/reset-authenticator`);
      assert.equal(self.status, 409);

      const oldSecret = ctx.totpSecrets.get(pat.email);
      const reset = await bo("POST", `/admins/${pat.platformAdminId}/reset-authenticator`);
      assert.equal(reset.status, 200, JSON.stringify(reset.body));
      assert.equal(reset.data.platformAdminId, pat.platformAdminId);

      // Signed out everywhere: the access token and the refresh cookie stop working
      assert.equal((await bo("GET", "/companies", undefined, pat.token)).status, 401);
      const refresh = await ctx.api("POST", "/backoffice/auth/refresh", {
        cookies: ctx.refreshCookie(pat.refreshToken, "backoffice"),
      });
      assert.equal(refresh.status, 401);

      // The old recovery codes are gone; the next sign-in sets up a new authenticator
      const row = await platformAdmin(pat.email);
      assert.equal(row.totpEnabledAt, null);
      assert.equal(row.totpSecret, null);
      const [[codes]] = await ctx.sql.query(
        `SELECT COUNT(*) AS n FROM platform_admin_recovery_codes
         WHERE platformAdminId = ? AND status = 'Active'`,
        [pat.platformAdminId]
      );
      assert.equal(codes.n, 0);
      const next = await boLogin(pat.email, PAT_PASSWORD);
      assert.equal(next.data.setupRequired, true);
      assert.notEqual(next.data.setup.secret, oldSecret);

      const audit = await bo("GET", "/activity?action=ADMIN_TOTP_RESET");
      assert.equal(audit.data.activity.length, 1);
      assert.equal(audit.data.activity[0].admin.platformAdminId, su.admin.platformAdminId);
    });

    it("treats an unknown or deleted super admin as missing, and leaves it unchanged", async () => {
      assert.equal((await bo("POST", "/admins/nope/reset-authenticator")).status, 404);
      const added = await bo("POST", "/admins", {
        firstName: "Gone",
        lastName: "Admin",
        email: "gone-2fa@dgsports.test",
      });
      await ctx.signInSuperAdmin("gone-2fa@dgsports.test", added.data.temporaryPassword);
      await ctx.sql.query(`UPDATE platform_admins SET status = 'Deleted' WHERE email = ?`, [
        "gone-2fa@dgsports.test",
      ]);
      const res = await bo("POST", `/admins/${added.data.platformAdminId}/reset-authenticator`);
      assert.equal(res.status, 404);
      assert.ok((await platformAdmin("gone-2fa@dgsports.test")).totpEnabledAt, "unchanged");
    });

    it("refuses a back-office token for an account whose authenticator was never confirmed", async () => {
      const added = await bo("POST", "/admins", {
        firstName: "Half",
        lastName: "Way",
        email: "half-2fa@dgsports.test",
      });
      const signedIn = await ctx.signInSuperAdmin("half-2fa@dgsports.test", added.data.temporaryPassword);
      const changed = await bo(
        "PUT",
        "/auth/me/password",
        { currentPassword: added.data.temporaryPassword, newPassword: "Half-Way-Passw0rd-4" },
        signedIn.token
      );
      assert.equal((await bo("GET", "/companies", undefined, changed.data.token)).status, 200);
      await ctx.sql.query(`UPDATE platform_admins SET totpEnabledAt = NULL WHERE email = ?`, [
        "half-2fa@dgsports.test",
      ]);
      assert.equal((await bo("GET", "/companies", undefined, changed.data.token)).status, 401);
    });
  });

  describe("a suspended company", () => {
    const place = {};
    let owner;
    let moment;

    const call = (method, url, body) => ctx.api(method, url, { token: owner.token, body });
    const box = (method, url, body) =>
      ctx.api(method, url, { headers: { Authorization: `Device ${place.box}` }, body });
    const manila = (minutes) =>
      moment().tz("Asia/Manila").add(minutes, "minutes").format("YYYY-MM-DD HH:mm:ss");

    before(async () => {
      ({ moment } = await ctx.importFromBack("server/src/utils/dateUtils.js"));
      const company = await ctx.createCompany("Paused Courts");
      place.companyId = company.companyId;
      owner = company.owner;
      place.venueId = (await call("POST", "/admin/venues", { name: "Paused Main" })).data.venueId;
      const saved = await call("PUT", `/admin/booking-settings/${place.venueId}`, {
        deskHoldMinutes: 30,
        onlineHoldMinutes: 15,
        cancelCutoffHours: 24,
        checkInEarlyMinutes: 10,
        hours: ALL_DAY,
        rates: [
          { name: "All day", daysOfWeek: EVERY_DAY, startTime: "00:00", endTime: "24:00", pricePerHour: 300 },
        ],
      });
      assert.equal(saved.status, 200, JSON.stringify(saved.body));
      const courts = [];
      for (const n of [1, 2, 3]) {
        const court = await call("POST", "/admin/courts", {
          venueId: place.venueId,
          name: `Court ${n}`,
          cameraRtspUrl: `rtsp://u:p@10.0.56.${n}:554/stream1`,
        });
        assert.equal(court.status, 201, JSON.stringify(court.body));
        courts.push(court.data.courtId);
      }
      [place.endedCourt, place.bookedCourt, place.laterCourt] = courts;
      place.box = (await ctx.pairBox(null, place.venueId, "Paused Box")).data.token;
      assert.equal((await box("POST", "/device/heartbeat", { cameras: [] })).status, 200);

      // A game that just ended (its video still to send)
      const ended = await call("POST", "/admin/sessions", {
        courtId: place.endedCourt,
        startAt: manila(1),
        durationMinutes: 5,
      });
      assert.equal(ended.status, 201, JSON.stringify(ended.body));
      await ctx.sql.query(`UPDATE recording_sessions SET startAt = ?, endAt = ? WHERE sessionId = ?`, [
        manila(-20),
        manila(-2),
        ended.data.sessionId,
      ]);
      place.endedSession = ended.data.sessionId;
      const jobs = await gameJobs(ctx, place.box, place.endedSession);
      assert.equal(jobs.length, 1);
      place.job = jobs[0];

      // A free booking for now, to check in once suspended
      const now = moment().tz("Asia/Manila").startOf("hour");
      const booking = await call("POST", "/admin/bookings", {
        courtId: place.bookedCourt,
        date: now.format("YYYY-MM-DD"),
        startTime: now.format("HH:mm"),
        durationMinutes: 60,
        playerName: "Paula Paused",
        email: "paula@example.test",
        payment: "Free",
      });
      assert.equal(booking.status, 201, JSON.stringify(booking.body));
      place.bookingId = booking.data.bookingId;
      const detail = await call("GET", `/admin/bookings/${place.bookingId}`);
      place.manageToken = detail.data.booking.manageUrl.split("/booking/")[1];

      // A game later on, with a device paired to it, and a pairing key not used yet
      const later = await call("POST", "/admin/sessions", {
        courtId: place.laterCourt,
        startAt: manila(120),
        durationMinutes: 60,
      });
      assert.equal(later.status, 201, JSON.stringify(later.body));
      const key = async (name) =>
        (await call("POST", `/admin/sessions/${later.data.sessionId}/pairing-codes`, { name })).data
          .code;
      const paired = await ctx.api("POST", "/pair/app", { body: { code: await key("Tablet") } });
      assert.equal(paired.status, 201, JSON.stringify(paired.body));
      place.appToken = paired.data.token;
      place.unusedKey = await key("Phone");

      const suspended = await bo("POST", `/companies/${place.companyId}/suspend`);
      assert.equal(suspended.status, 200, JSON.stringify(suspended.body));
    });

    it("still gives the box its config, saying so, and the jobs of games already played", async () => {
      const config = await box("GET", "/device/config");
      assert.equal(config.status, 200);
      assert.equal(config.data.companySuspended, true);
      assert.ok(config.data.courts.length >= 1, "it keeps recording what's running");

      const jobs = await box("GET", "/device/jobs?wait=0");
      assert.equal(jobs.status, 200, JSON.stringify(jobs.body));
      assert.ok(jobs.data.jobs.some((j) => j.sessionVideoId === place.job.sessionVideoId));
      const sent = await box("POST", `/device/game-videos/${place.job.sessionVideoId}/drive-session`, {
        sizeBytes: 1000,
        durationSeconds: 60,
        gaps: [],
      });
      assert.equal(sent.status, 200, JSON.stringify(sent.body));
    });

    it("then tells the box to pause — 403 with Retry-After, never a 401 — and keeps it enrolled", async () => {
      const [[before]] = await ctx.sql.query(
        `SELECT status, tokenHash FROM devices WHERE venueId = ?`,
        [place.venueId]
      );
      const jobs = await box("GET", "/device/jobs?wait=5");
      assert.equal(jobs.status, 403, JSON.stringify(jobs.body));
      assert.equal(jobs.body.code, "COMPANY_SUSPENDED");
      assert.equal(jobs.headers.get("retry-after"), "300");
      assert.equal((await box("POST", "/device/heartbeat", { cameras: [] })).status, 200);
      const [[afterRow]] = await ctx.sql.query(
        `SELECT status, tokenHash FROM devices WHERE venueId = ?`,
        [place.venueId]
      );
      assert.deepEqual(afterRow, before);
    });

    it("starts no game from a booking", async () => {
      const res = await ctx.api("POST", `/public/bookings/${place.manageToken}/check-in`);
      assert.equal(res.status, 403, JSON.stringify(res.body));
      assert.equal(res.body.code, "COMPANY_SUSPENDED");
      const [[row]] = await ctx.sql.query(`SELECT sessionId FROM bookings WHERE bookingId = ?`, [
        place.bookingId,
      ]);
      assert.equal(row.sessionId, null);
    });

    it("pairs no new device, and a device for a game not started yet waits (never unpaired)", async () => {
      const pair = await ctx.api("POST", "/pair/app", { body: { code: place.unusedKey } });
      assert.equal(pair.status, 403, JSON.stringify(pair.body));
      assert.equal(pair.body.code, "COMPANY_SUSPENDED");
      const app = await ctx.api("GET", "/app/session", {
        headers: { Authorization: `App ${place.appToken}` },
      });
      assert.equal(app.status, 403);
      assert.equal(app.body.code, "COMPANY_SUSPENDED");
    });

    it("goes on as before once the company is active again", async () => {
      assert.equal((await bo("POST", `/companies/${place.companyId}/reactivate`)).status, 200);
      const config = await box("GET", "/device/config");
      assert.equal(config.data.companySuspended, false);
      assert.equal((await box("GET", "/device/jobs?wait=0")).status, 200);
      const app = await ctx.api("GET", "/app/session", {
        headers: { Authorization: `App ${place.appToken}` },
      });
      assert.equal(app.status, 200);
      assert.equal((await ctx.api("POST", "/pair/app", { body: { code: place.unusedKey } })).status, 201);
      const checkIn = await ctx.api("POST", `/public/bookings/${place.manageToken}/check-in`);
      assert.equal(checkIn.status, 201, JSON.stringify(checkIn.body));
    });
  });
});
