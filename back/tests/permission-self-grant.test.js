import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { startTestApp } from "./helpers/testApp.js";

// BUG-012: staff who manage users and roles can't raise their own access, and can't
// give anyone more than they hold themselves. The Owner is exempt.
describe("no self-granted permissions (BUG-012)", () => {
  let ctx;
  let ownerToken;
  let perms; // all permissions
  let userMgmt; // the users.* permissions
  let payments; // a permission the manager doesn't hold
  let manager; // users list + roles write, nothing else
  let target; // another staff member with no access

  const idOf = (module, submodule = null) =>
    perms.find((p) => p.module === module && (p.submodule ?? null) === submodule)?.permissionId;

  before(async () => {
    ctx = await startTestApp();
    ownerToken = (await ctx.owner()).token;
    perms = (await ctx.api("GET", "/admin/permissions", { token: ownerToken })).data.permissions;
    userMgmt = perms.filter((p) => p.module === "users");
    payments = idOf("payments") || perms.find((p) => p.module === "payments")?.permissionId;
    assert.ok(userMgmt.length >= 2 && payments, "permission rows exist");

    manager = await ctx.createStaff("Manager");
    const set = await ctx.api("POST", `/admin/roles/${manager.roleId}/permissions`, {
      token: ownerToken,
      body: { permissions: userMgmt.map((p) => ({ permissionId: p.permissionId, accessLevel: "write" })) },
    });
    assert.equal(set.status, 200);
    target = await ctx.createStaff("Target");
  });

  after(() => ctx?.stop());

  const grant = (who, accountId, permissions) =>
    ctx.api("POST", `/admin/user-permissions/${accountId}/bulk`, { token: who, body: { permissions } });

  it("refuses changing your own overrides", async () => {
    const bulk = await grant(manager.token, manager.accountId, [{ permissionId: payments, accessLevel: "write" }]);
    assert.equal(bulk.status, 403);
    const single = await ctx.api("POST", `/admin/user-permissions/${manager.accountId}`, {
      token: manager.token,
      body: { permissionId: payments, accessLevel: "write" },
    });
    assert.equal(single.status, 403);
    const [rows] = await ctx.sql.query(`SELECT COUNT(*) AS n FROM user_permissions WHERE accountId = ?`, [
      manager.accountId,
    ]);
    assert.equal(rows[0].n, 0);
  });

  it("refuses granting someone else more than you hold", async () => {
    const res = await grant(manager.token, target.accountId, [{ permissionId: payments, accessLevel: "write" }]);
    assert.equal(res.status, 403);
  });

  it("allows granting up to your own level", async () => {
    const res = await grant(manager.token, target.accountId, [
      { permissionId: userMgmt[0].permissionId, accessLevel: "read" },
    ]);
    assert.equal(res.status, 200);
  });

  it("keeps an override above your level when it's re-saved unchanged", async () => {
    // The Owner gave the target payments write; the manager re-saves the list unchanged
    assert.equal((await grant(ownerToken, target.accountId, [{ permissionId: payments, accessLevel: "write" }])).status, 200);
    const res = await grant(manager.token, target.accountId, [
      { permissionId: payments, accessLevel: "write" },
      { permissionId: userMgmt[0].permissionId, accessLevel: "read" },
    ]);
    assert.equal(res.status, 200);
  });

  it("refuses an unknown permission", async () => {
    const res = await grant(manager.token, target.accountId, [
      { permissionId: "00000000-0000-0000-0000-000000000000", accessLevel: "read" },
    ]);
    assert.ok([400, 403].includes(res.status), `got ${res.status}`);
  });

  it("refuses editing the role you hold, and raising another role above your level", async () => {
    const own = await ctx.api("POST", `/admin/roles/${manager.roleId}/permissions`, {
      token: manager.token,
      body: { permissions: [{ permissionId: payments, accessLevel: "write" }] },
    });
    assert.equal(own.status, 403);
    const other = await ctx.api("POST", `/admin/roles/${target.roleId}/permissions`, {
      token: manager.token,
      body: { permissions: [{ permissionId: payments, accessLevel: "write" }] },
    });
    assert.equal(other.status, 403);
    const within = await ctx.api("POST", `/admin/roles/${target.roleId}/permissions`, {
      token: manager.token,
      body: { permissions: [{ permissionId: userMgmt[0].permissionId, accessLevel: "read" }] },
    });
    assert.equal(within.status, 200);
  });

  it("refuses moving a user into a role that holds more than you", async () => {
    const strong = await ctx.createStaff("Strong", { access: "write" });
    const res = await ctx.api("PUT", `/admin/users/${target.accountId}`, {
      token: manager.token,
      body: { firstName: "Target", lastName: "Staff", roleId: strong.roleId },
    });
    assert.equal(res.status, 403);
    const self = await ctx.api("PUT", `/admin/users/${manager.accountId}`, {
      token: manager.token,
      body: { firstName: "Manager", lastName: "Staff", roleId: target.roleId },
    });
    assert.equal(self.status, 403);
  });

  it("still lets the Owner grant anything", async () => {
    const res = await grant(ownerToken, target.accountId, [{ permissionId: payments, accessLevel: "write" }]);
    assert.equal(res.status, 200);
  });

  // Round 2: removing an override drops the user back to their role's level — that counts
  // as granting it, so it may not lift anyone above the remover
  it("refuses removing a restriction that would lift someone above you", async () => {
    const strong = await ctx.createStaff("Restricted", { access: "write" }); // role: everything at write
    // The Owner restricts them: no payments
    assert.equal((await grant(ownerToken, strong.accountId, [{ permissionId: payments, accessLevel: "none" }])).status, 200);
    const overrides = (await ctx.api("GET", `/admin/user-permissions/${strong.accountId}`, { token: ownerToken })).data
      .userPermissions;
    const restriction = overrides.find((o) => o.permissionId === payments);
    assert.ok(restriction, "the restriction exists");

    const one = await ctx.api("DELETE", `/admin/user-permissions/${strong.accountId}/${restriction.userPermissionId}`, {
      token: manager.token,
    });
    assert.equal(one.status, 403);
    const all = await grant(manager.token, strong.accountId, []);
    assert.equal(all.status, 403);
    const [[still]] = await ctx.sql.query(
      `SELECT accessLevel FROM user_permissions WHERE accountId = ? AND permissionId = ?`,
      [strong.accountId, payments]
    );
    assert.equal(still.accessLevel, "none");

    // Removing an override whose role level the manager holds is fine
    assert.equal(
      (await grant(ownerToken, strong.accountId, [
        { permissionId: payments, accessLevel: "none" },
        { permissionId: userMgmt[0].permissionId, accessLevel: "read" },
      ])).status,
      200
    );
    const ok = await grant(manager.token, strong.accountId, [{ permissionId: payments, accessLevel: "none" }]);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));

    // The Owner can lift it
    assert.equal((await grant(ownerToken, strong.accountId, [])).status, 200);
  });
});
