/**
 * BUG-012: nobody raises their own access, or grants more than they hold.
 *
 * Staff with Users or Roles write can manage other staff's permissions, roles and role
 * assignments — but only up to the level they hold themselves for each permission, and
 * never their own account's overrides or the role they hold. The Owner is exempt.
 *
 * `query(sql, params)` returns rows: pass `req.db.query.bind(req.db)` outside a
 * transaction, or `txQuery(conn)` inside one.
 */

const RANK = { none: 0, read: 1, write: 2 };

/** A row-returning query function for a transaction connection. */
export const txQuery = (conn) => async (sql, params) => (await conn.execute(sql, params))[0];

/** Whether the caller holds the Owner role (who holds every permission). */
export const isOwnerCaller = async (query, user) => {
  if (!user?.roleId) return false;
  const rows = await query(`SELECT roleName FROM roles WHERE roleId = ? LIMIT 1`, [user.roleId]);
  return rows[0]?.roleName === "Owner";
};

/**
 * The caller's level for every permission: their own override if there is one, else
 * their role's — the same rule `checkPermission` applies. Map<permissionId, level>.
 */
export const callerLevels = async (query, user) => {
  const [roleRows, userRows] = await Promise.all([
    query(`SELECT permissionId, accessLevel FROM role_permissions WHERE roleId = ?`, [user.roleId || ""]),
    query(`SELECT permissionId, accessLevel FROM user_permissions WHERE accountId = ?`, [user.accountId]),
  ]);
  const levels = new Map(roleRows.map((r) => [r.permissionId, r.accessLevel]));
  for (const r of userRows) levels.set(r.permissionId, r.accessLevel);
  return levels;
};

/**
 * Why `grants` ([{ permissionId, accessLevel }]) can't be given, or null when they can.
 * A grant the target already has at that level (`current`: Map<permissionId, level>) is
 * always allowed, so re-saving an unchanged list works even when it holds more than the
 * caller does. Unknown or inactive permissions are refused.
 *
 * @returns {Promise<null | { status: number, message: string }>}
 */
export const grantProblem = async (query, user, grants, current = new Map()) => {
  const list = (grants || []).filter((g) => g && g.permissionId);
  if (list.length === 0) return null;

  const ids = [...new Set(list.map((g) => g.permissionId))];
  const known = await query(
    `SELECT permissionId FROM permissions WHERE status = 'Active' AND permissionId IN (${ids.map(() => "?").join(", ")})`,
    ids
  );
  if (known.length !== ids.length) return { status: 400, message: "Unknown permission" };

  if (await isOwnerCaller(query, user)) return null;

  const mine = await callerLevels(query, user);
  const above = list.some(
    (g) =>
      current.get(g.permissionId) !== g.accessLevel &&
      (RANK[g.accessLevel] ?? 0) > (RANK[mine.get(g.permissionId)] ?? 0)
  );
  return above
    ? { status: 403, message: "You can't give access above your own — ask the Owner" }
    : null;
};

/** Every { permissionId, accessLevel } a role holds — to check a role being assigned. */
export const roleGrants = (query, roleId) =>
  query(`SELECT permissionId, accessLevel FROM role_permissions WHERE roleId = ?`, [roleId]);

/** Refusal for touching your own access (own account's overrides, or the role you hold). */
export const SELF_EDIT = { status: 403, message: "You can't change your own access — ask another admin or the Owner" };
