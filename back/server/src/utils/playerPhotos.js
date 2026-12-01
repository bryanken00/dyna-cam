import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import APIError, { ERROR_CODES } from "./APIError.js";
import { getCurrentTimestampLocal } from "./dateUtils.js";
import { signUploadUrl, UPLOAD_URL_PREFIX } from "./file/signedUrl.js";
import { upload } from "./file/uploads.js";

/**
 * CR-052: a player's own profile picture — never Google's.
 *
 * Files live in public/uploads/admin/player-photos/{playerId}/, a folder the
 * server builds from the signed-in player (never a client value). Staff can't
 * reach it through /upload: canAccessUpload() knows no "player-photos" folder.
 * Each upload is redrawn as a 512 px square JPEG, which also drops the photo's
 * EXIF (location, camera) — what the player picked never reaches anyone as is.
 */

const UPLOAD_ROOT = path.resolve("public", "uploads");
const FOLDER = "player-photos";
const SIZE = 512;

const folderOf = (playerId) => `uploads/admin/${FOLDER}/${playerId}`;

/** multer for PUT /player/me/photo — field `photo`, JPG / PNG / WebP, 5 MB. */
export const playerPhotoUpload = upload({
  filePath: (req) => folderOf(req.player.playerId),
  allowedTypes: {
    "image/jpeg": [".jpg", ".jpeg"],
    "image/png": [".png"],
    "image/webp": [".webp"],
  },
  maxFileSize: 1024 * 1024 * 5,
});

const removeQuietly = (absolutePath) => fs.promises.unlink(absolutePath).catch(() => {});

/**
 * The absolute file of a stored path, only when it is inside this player's own
 * folder — anything else (a Google link from before, someone else's file) is null.
 */
const ownFile = (playerId, storedPath) => {
  if (typeof storedPath !== "string" || !storedPath.startsWith(UPLOAD_URL_PREFIX)) return null;
  const absolutePath = path.resolve(storedPath.replace(/^[/\\]+/, ""));
  const folder = path.join(UPLOAD_ROOT, "admin", FOLDER, playerId);
  return absolutePath.startsWith(folder + path.sep) ? absolutePath : null;
};

/**
 * Redraw the uploaded file as a square JPEG next to it and remove the original.
 * @returns {Promise<string>} the stored path of the new file
 * @throws {APIError} 400 when the picture can't be read
 */
export const squarePhoto = async (file) => {
  const target = path.join(path.dirname(file.path), `${crypto.randomBytes(32).toString("hex")}.jpg`);
  try {
    await sharp(file.path)
      .rotate() // follow the phone's orientation before EXIF is dropped
      .resize(SIZE, SIZE, { fit: "cover" })
      .jpeg({ quality: 85, mozjpeg: true })
      .toFile(target);
  } catch {
    await removeQuietly(target);
    throw new APIError(
      "Couldn't read that picture — try another one",
      400,
      ERROR_CODES.VALIDATION_FAILED
    );
  } finally {
    await removeQuietly(file.path);
  }
  return `/${path.relative(process.cwd(), target).split(path.sep).join("/")}`;
};

/**
 * Point the player's picture at `storedPath` (null = no picture) and remove the
 * file it replaces. The row is locked so two uploads at once can't both keep
 * the same old file or leave one behind.
 * @returns {Promise<object>} the updated player row (playerView's fields)
 */
export const setPlayerPhoto = async (db, playerId, storedPath) => {
  const now = getCurrentTimestampLocal();
  let conn;
  let previous = null;
  try {
    conn = await db.beginTransaction();
    const [rows] = await conn.execute(
      `SELECT photoUrl FROM players WHERE playerId = ? AND status = 'Active' LIMIT 1 FOR UPDATE`,
      [playerId]
    );
    if (rows.length === 0) {
      await db.rollback(conn);
      conn = null;
      throw new APIError("Sign in again", 401, ERROR_CODES.TOKEN_INVALID);
    }
    previous = rows[0].photoUrl;
    await conn.execute(`UPDATE players SET photoUrl = ?, dateUpdated = ? WHERE playerId = ?`, [
      storedPath,
      now,
      playerId,
    ]);
    const [updated] = await conn.execute(
      `SELECT playerId, email, firstName, middleName, lastName, name, photoUrl, phone,
              profileCompletedAt
       FROM players WHERE playerId = ? LIMIT 1`,
      [playerId]
    );
    await db.commit(conn);
    conn = null;

    const old = previous !== storedPath ? ownFile(playerId, previous) : null;
    if (old) await removeQuietly(old);
    return updated[0];
  } catch (err) {
    if (conn) await db.rollback(conn);
    // The new file is no one's picture now
    const orphan = ownFile(playerId, storedPath);
    if (orphan) await removeQuietly(orphan);
    throw err;
  }
};

/** The picture as the player's pages show it: their own upload, signed — or null. */
export const playerPhotoLink = (storedPath) =>
  typeof storedPath === "string" && storedPath.startsWith(`${UPLOAD_URL_PREFIX}admin/${FOLDER}/`)
    ? signUploadUrl(storedPath)
    : null;
