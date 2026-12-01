const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
function load(file, stubs) {
  const original = Module._load;
  const path = require.resolve(file);
  delete require.cache[path];
  Module._load = function(request, parent, ...args) {
    return Object.hasOwn(stubs, request) ? stubs[request] : original.call(this, request, parent, ...args);
  };
  try { return require(path); } finally { Module._load = original; }
}
const Op = { in: Symbol('in') };
const staffRoles = ['Store Staff', 'Head Manager'];
const denied = () => Object.assign(new Error('Denied'), { status: 404 });
const tx = { LOCK: { UPDATE: 'UPDATE' } };
const validOwner = { id: 'owner', merchant: [{ id: 'A' }], account: { merchants: [{ id: 'A' }], subscribe_exists: [] } };
const rules = load('../../utils/accountManagement', {
  '../models': { user: {}, role: {}, auth_session: {} }, sequelize: { Op },
  './authSession': { sessionInclude: () => [], sessionScope: x => x.scope },
  './tenantScope': { staffRoles, denied, findManagedUser: async () => {} },
});
test('pagination bounds and stable defaults', () => {
  assert.deepEqual(rules.pagination(), { limit: 10, offset: 0 });
  assert.deepEqual(rules.pagination({ page: '3', limit: '20' }), { limit: 20, offset: 40 });
  for (const query of [{ limit: 101 }, { page: 0 }, { page: '2x' }, { limit: ['2'] }, { limit: -1 }, { page: 100001 }]) assert.throws(() => rules.pagination(query), { status: 422 });
});
test('merchant capacity ignores expired, trial and unpaid subscriptions', () => {
  const now = new Date('2026-12-01');
  const plan = { order_id: 'PAID', transaction_status: 'settlement', end_date: '2027-01-01', subscribe: { merchant_limit: 3 } };
  assert.equal(rules.activePaidLimit([plan, { ...plan, end_date: '2026-01-01', subscribe: { merchant_limit: 99 } }, { ...plan, order_id: 'TRIAL', subscribe: { merchant_limit: 99 } }, { ...plan, transaction_status: 'pending', subscribe: { merchant_limit: 99 } }], now), 3);
  assert.equal(rules.activePaidLimit([], now), 0);
});
test('owner mutation re-reads scope inside transaction after row lock', async () => {
  const calls = [];
  const current = { id: 'owner', scope: { role: 'Head Manager', merchant: [{ id: 'A' }] } };
  const helper = load('../../utils/accountManagement', {
    '../models': { user: { findOne: async query => { calls.push(query); return current; } }, role: {}, auth_session: {} }, sequelize: { Op },
    './authSession': { sessionInclude: () => [], sessionScope: x => x.scope },
    './tenantScope': { staffRoles, denied, findManagedUser: async () => {} },
  });
  await assert.rejects(helper.lockOwner(validOwner, tx), { status: 404 });
  assert.equal(calls[0].lock, 'UPDATE'); assert.equal(calls[1].transaction, tx);
  current.scope.role = 'Owner';
  assert.equal((await helper.lockOwner(validOwner, tx)).account, current);
});
test('managed user is checked before and after lock', async () => {
  let checks = 0; let locked = false;
  const helper = load('../../utils/accountManagement', {
    '../models': { user: { findOne: async query => { locked = query.lock === 'UPDATE'; return {}; } }, role: {}, auth_session: {} }, sequelize: { Op },
    './authSession': {}, './tenantScope': { staffRoles, denied, findManagedUser: async () => { if (++checks === 2) throw denied(); return {}; } },
  });
  await assert.rejects(helper.lockManagedUser(validOwner, 'staff', tx), { status: 404 });
  assert.equal(checks, 2); assert.equal(locked, true);
});
function userController(overrides = {}) {
  return load('../../controllers/userController', {
    bcryptjs: { hash: async () => 'hash' }, '../models': overrides.models || {}, sequelize: { Op },
    '../utils/db': { dbTransaction: async fn => fn(tx) }, 'express-validator': { validationResult: () => ({ isEmpty: () => true }) },
    '../utils/tenantScope': { merchantIds: account => account.merchant.map(m => m.id), findManagedUser: async () => ({ id: 'staff' }), staffRoles, findOwned: async () => ({ id: 'A' }), ...overrides.tenant },
    '../utils/masterImage': { withMasterImage: async (req, old, persist) => persist(old) },
    '../utils/accountManagement': { ...rules, lockOwner: async () => validOwner, staffView: async () => ({ id: 'staff' }), ...overrides.rules },
  });
}
const response = () => ({ sendSuccess(data, message, status) { this.data = data; this.message = message; this.status = status; } });
const fail = error => { throw error; };
test('staff password and role update revokes sessions without accepting merchant or deletedAt fields', async () => {
  const calls = [];
  const target = { id: 'staff', async update(values, options) { calls.push(['update', values, options.transaction]); }, async setRoles(roles) { calls.push(['roles', roles]); } };
  const controller = userController({ rules: { lockManagedUser: async () => target, requireStaffRole: async () => ({ id: 'role' }), revokeUserSessions: async (id, transaction) => calls.push(['revoke', id, transaction]) } });
  await controller.update({ user: validOwner, params: { id: 'staff' }, body: { firstName: 'Updated', password: 'local-test', roleId: 'role', deletedAt: 1, merchant_id: 'B' } }, response(), fail);
  assert.deepEqual(calls, [['update', { firstName: 'Updated', password: 'hash' }, tx], ['roles', ['role']], ['revoke', 'staff', tx]]);
});
test('ordinary staff edit does not rewrite password or revoke sessions', async () => {
  const controller = userController({ rules: { lockManagedUser: async () => ({ id: 'staff', async update(values) { assert.deepEqual(values, { lastName: 'New' }); } }), revokeUserSessions: async () => assert.fail('Unexpected revocation') } });
  await controller.update({ user: validOwner, params: { id: 'staff' }, body: { lastName: 'New' } }, response(), fail);
});
test('staff soft deletion revokes sessions in same transaction and returns no password', async () => {
  let revoked = false;
  const controller = userController({ rules: { lockManagedUser: async () => ({ id: 'staff', password: 'hash', async update(values, options) { assert.ok(values.deletedAt instanceof Date); assert.equal(options.transaction, tx); } }), revokeUserSessions: async (id, transaction) => { assert.equal(transaction, tx); revoked = true; } } });
  const res = response(); await controller.destroy({ user: validOwner, params: { id: 'staff' } }, res, fail);
  assert.equal(revoked, true); assert.deepEqual(res.data, { id: 'staff' });
});
test('merchant assignment rejects a foreign merchant and avoids duplicate assignment', async () => {
  const target = { id: 'staff', merchants: [{ id: 'A' }], addMerchant: async () => assert.fail('Unexpected assignment') };
  const controller = userController({ rules: { lockManagedUser: async () => target }, tenant: { findOwned: async (_, model, id) => { if (id !== 'A') throw denied(); return { id }; } } });
  await controller.assignMerchant({ user: validOwner, body: { userId: 'staff', merchantId: 'A' } }, response(), fail);
  let error; await controller.assignMerchant({ user: validOwner, body: { userId: 'staff', merchantId: 'B' } }, response(), e => error = e);
  assert.equal(error.status, 404);
});
function merchantController(record, owner = validOwner) {
  return load('../../controllers/merchantController', {
    '../models': { merchant: { findOne: async () => record, create: async () => assert.fail('Unexpected creation') }, merchant_user: {} }, sequelize: { Op },
    '../utils/db': { dbTransaction: async fn => fn(tx) }, 'express-validator': { validationResult: () => ({ isEmpty: () => true }) },
    '../utils/tenantScope': { merchantIds: account => account.merchant.map(m => m.id), findOwned: async () => record },
    '../utils/masterImage': { withMasterImage: async (req, old, persist) => persist(old) },
    '../utils/accountManagement': { ...rules, lockOwner: async () => owner },
  });
}
test('primary merchant deletion is blocked without writing', async () => {
  const controller = merchantController({ merchant_type: 'Main', update: async () => assert.fail('Unexpected delete') });
  let error; await controller.destroy({ user: validOwner, params: { id: 'A' } }, response(), e => error = e);
  assert.equal(error.status, 409);
});
test('merchant update cannot alter ownership, type, or delete marker', async () => {
  const record = { logo: 'old', async update(values) { assert.deepEqual(values, { address: 'New address' }); } };
  await merchantController(record).update({ user: validOwner, params: { id: 'A' }, body: { address: 'New address', merchant_type: 'Main', deletedAt: 1, logo: 'foreign' } }, response(), fail);
});
test('merchant create rejects plan quota even if current session exposes fewer merchants', async () => {
  const owner = { ...validOwner, account: { merchants: [{ id: 'A' }, { id: 'B' }], subscribe_exists: [{ order_id: 'PAID', transaction_status: 'settlement', end_date: '2099-01-01', subscribe: { merchant_limit: 2 } }] } };
  let error; await merchantController({}, owner).store({ user: owner, body: {} }, response(), e => error = e);
  assert.equal(error.status, 403);
});
