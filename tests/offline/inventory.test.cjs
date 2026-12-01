const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const A = '10000000-0000-4000-8000-000000000001';
const B = '10000000-0000-4000-8000-000000000002';
const M = '20000000-0000-4000-8000-000000000001';
const P = '30000000-0000-4000-8000-000000000001';
const account = { id: 'actor', merchant: [{ id: M }] };
const error = status => Object.assign(new Error('test error'), { status });

function load(file, stubs) {
  const original = Module._load;
  const path = require.resolve(file);
  delete require.cache[path];
  Module._load = function(request, parent, ...args) {
    return Object.hasOwn(stubs, request) ? stubs[request] : original.call(this, request, parent, ...args);
  };
  try { return require(path); } finally { Module._load = original; }
}
function fixture({ kind = 'merchant', stock = 10, store = 2, qty = 4, foreign = false, duplicate = false, historyError = false, closed = false } = {}) {
  let state = { purchase: { id: P, merchant_id: M, status: 'pending' }, warehouse: { id: 'w', stock, minimum_stock: 3 }, store: { id: 's', stock: store, minimum_stock: 3 }, histories: [], items: [{ raw_material_id: A, qty }] };
  const lock = Symbol('update');
  const tx = { LOCK: { UPDATE: lock } };
  const locks = [];
  const assertLock = q => { assert.equal(q.transaction, tx); assert.equal(q.lock, lock); };
  const row = key => ({ ...state[key], async update(values, options) { assert.equal(options.transaction, tx); Object.assign(state[key], values); Object.assign(this, values); } });
  const db = {
    merchant: { findOne: async q => { assertLock(q); locks.push('merchant'); return closed ? null : { id: M }; } },
    master_raw_material: { findOne: async q => { assertLock(q); locks.push('material'); return { id: q.where.id, merchant_id: M }; } },
    [`purchase_${kind}`]: { findOne: async q => { assertLock(q); locks.push('purchase'); return row('purchase'); }, create: async (values, options) => { assert.equal(options.transaction, tx); Object.assign(state.purchase, values); return row('purchase'); } },
    [`purchase_${kind}_item`]: { findAll: async q => { assert.equal(q.transaction, tx); return state.items; }, bulkCreate: async (items, options) => { assert.equal(options.transaction, tx); state.items = items; } },
  };
  for (const k of ['warehouse', 'store']) {
    db[`raw_material_${k}`] = { findAll: async q => { assertLock(q); locks.push(k); return duplicate ? [row(k), row(k)] : [row(k)]; } };
    db[`raw_material_${k}_history`] = { create: async (values, options) => { assert.equal(options.transaction, tx); if (historyError && k === 'store') throw new Error('history failure'); state.histories.push({ kind: k, ...values }); } };
  }
  const tenant = { denied: () => error(404), assertMerchant: (actor, id) => { if (!actor.merchant.some(m => m.id === id)) throw error(404); }, findOwned: async (actor, model, id, opts) => { if (model === 'master_raw_material' && foreign) throw error(404); if (opts?.merchantId) assert.equal(opts.merchantId, M); return { id, merchant_id: M }; } };
  const dbTransaction = async callback => { const before = structuredClone(state); try { return await callback(tx); } catch (e) { state = before; throw e; } };
  const inventory = load('../../utils/inventory', { '../models': db, './tenantScope': tenant });
  const procurement = load('../../utils/procurement', { '../models': db, './tenantScope': tenant, './inventory': inventory, './db': { dbTransaction } });
  return { inventory, procurement, state: () => state, locks };
}

test('quantity rejects negative, decimal, empty, boolean, overflow, and accepts integer strings', () => {
  const { quantity } = fixture().inventory;
  for (const v of [-1, 1.1, '', true, null, '1e3', 2147483648, 0]) assert.throws(() => quantity(v), { status: 422 });
  assert.equal(quantity('5'), 5);
  assert.equal(quantity(0, 0), 0);
});
test('stock status tracks empty, restock, and safe; underflow and overflow reject', () => {
  const { stockValues } = fixture().inventory;
  const row = { stock: 5, minimum_stock: 3 };
  assert.equal(stockValues(row, -5).stock_status, 'empty');
  assert.equal(stockValues(row, -3).stock_status, 'restock');
  assert.equal(stockValues(row, -2).stock_status, 'safe');
  assert.equal(stockValues(row, 0, 6).stock_status, 'restock');
  assert.throws(() => stockValues(row, -6), { status: 409 });
  assert.throws(() => stockValues({ stock: 2147483647, minimum_stock: 0 }, 1), { status: 409 });
});
test('material input normalizes, orders, and rejects duplicate and malformed IDs', () => {
  const { normalizeMaterials } = fixture().inventory;
  assert.deepEqual(normalizeMaterials([{ id: B, qty: '2' }, { id: A, qty: 1 }]), [{ id: A, qty: 1 }, { id: B, qty: 2 }]);
  assert.throws(() => normalizeMaterials([{ id: A, qty: 1 }, { id: A, qty: 1 }]), { status: 422 });
  assert.throws(() => normalizeMaterials([{ id: 'bad', qty: 1 }]), { status: 422 });
  assert.throws(() => normalizeMaterials([]), { status: 422 });
});
test('merchant approval transfers stock and records both movements in one transaction', async () => {
  const f = fixture();
  await f.procurement.changePurchase('merchant', account, P, 'approved');
  assert.equal(f.state().warehouse.stock, 6); assert.equal(f.state().store.stock, 6);
  assert.equal(f.state().purchase.status, 'approved');
  assert.deepEqual(f.state().histories.map(h => [h.kind, h.type, h.qty]), [['warehouse', 'out', 4], ['store', 'in', 4]]);
  assert.ok(f.locks.indexOf('merchant') < f.locks.indexOf('purchase'));
  assert.ok(f.locks.indexOf('material') < f.locks.indexOf('warehouse'));
});
test('repeated approval cannot mutate inventory twice', async () => {
  const f = fixture(); await f.procurement.changePurchase('merchant', account, P, 'approved');
  const before = structuredClone(f.state());
  await assert.rejects(f.procurement.changePurchase('merchant', account, P, 'approved'), { status: 409 });
  assert.deepEqual(f.state(), before);
});
test('insufficient warehouse stock rejects approval without change', async () => {
  const f = fixture({ stock: 3 }); const before = structuredClone(f.state());
  await assert.rejects(f.procurement.changePurchase('merchant', account, P, 'approved'), { status: 409 });
  assert.deepEqual(f.state(), before);
});
test('merchant rollback restores balances and cannot run twice', async () => {
  const f = fixture(); await f.procurement.changePurchase('merchant', account, P, 'approved');
  await f.procurement.changePurchase('merchant', account, P, 'rejected', true);
  assert.equal(f.state().warehouse.stock, 10); assert.equal(f.state().store.stock, 2);
  assert.equal(f.state().purchase.approved_by, account.id); assert.equal(f.state().histories.length, 4);
  await assert.rejects(f.procurement.changePurchase('merchant', account, P, 'rejected', true), { status: 409 });
});
test('rollback after usage rejects without partial warehouse credit', async () => {
  const f = fixture(); await f.procurement.changePurchase('merchant', account, P, 'approved');
  f.state().store.stock = 1; const before = structuredClone(f.state());
  await assert.rejects(f.procurement.changePurchase('merchant', account, P, 'rejected', true), { status: 409 });
  assert.deepEqual(f.state(), before);
});
test('history failure rolls back both stock mutations in transaction mock', async () => {
  const f = fixture({ historyError: true }); const before = structuredClone(f.state());
  await assert.rejects(f.procurement.changePurchase('merchant', account, P, 'approved'), /history failure/);
  assert.deepEqual(f.state(), before);
});
test('reject pending purchase without changing inventory', async () => {
  const f = fixture(); await f.procurement.changePurchase('merchant', account, P, 'rejected');
  assert.equal(f.state().warehouse.stock, 10); assert.equal(f.state().store.stock, 2); assert.equal(f.state().histories.length, 0);
});
test('warehouse approval and rollback affect warehouse only', async () => {
  const f = fixture({ kind: 'warehouse' }); await f.procurement.changePurchase('warehouse', account, P, 'approved');
  assert.equal(f.state().warehouse.stock, 14); assert.equal(f.state().store.stock, 2);
  await f.procurement.changePurchase('warehouse', account, P, 'rejected', true);
  assert.equal(f.state().warehouse.stock, 10); assert.equal(f.state().histories.length, 2);
});
test('purchase creation rejects foreign material even when user can access purchase merchant', async () => {
  const f = fixture({ foreign: true }); const before = structuredClone(f.state());
  await assert.rejects(f.procurement.createPurchase('merchant', account, { merchant_id: M, materials: [{ id: A, qty: 1 }], desc: 'test' }), { status: 404 });
  assert.deepEqual(f.state(), before);
});
test('legacy foreign items, duplicate stock, and closed merchant are rejected before mutation', async () => {
  for (const [options, status] of [[{ foreign: true }, 404], [{ duplicate: true }, 409], [{ closed: true }, 404]]) {
    const f = fixture(options); const before = structuredClone(f.state());
    await assert.rejects(f.procurement.changePurchase('merchant', account, P, 'approved'), { status });
    assert.deepEqual(f.state(), before);
  }
});
