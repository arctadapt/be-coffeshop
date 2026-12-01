const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const money = require('../../utils/cashierMoney');
const { pagination } = require('../../utils/cashierPagination');
const generateOrderId = require('../../utils/generateOrderId');
const A = '10000000-0000-4000-8000-000000000001';
const B = '10000000-0000-4000-8000-000000000002';
const C = '10000000-0000-4000-8000-000000000003';
const M = '10000000-0000-4000-8000-000000000004';
const X = '10000000-0000-4000-8000-000000000005';
const error = status => Object.assign(new Error('test error'), { status });
const line = { subtotal: 25001, addons: [{ subtotal: 1000 }] };
const activeDiscount = (percentage, id = A) => ({ id, percentage, start_date: '2020-01-01', end_date: '2099-01-01' });
function load(file, stubs) {
  const original = Module._load;
  const path = require.resolve(file);
  delete require.cache[path];
  Module._load = function(request, parent, ...args) { return Object.hasOwn(stubs, request) ? stubs[request] : original.call(this, request, parent, ...args); };
  try { return require(path); } finally { Module._load = original; }
}
function fixture({ foreign = false, addonForeign = false, receiptError = false } = {}) {
  let state = { orders: [], lines: [], addons: [], taxes: [], discounts: [], receipts: [] };
  const lock = Symbol('update');
  const t = { LOCK: { UPDATE: lock } };
  const check = q => assert.equal(q.transaction, t);
  const locked = q => { check(q); assert.equal(q.lock, lock); };
  const row = entry => ({ ...entry, async update(values, q) { check(q); Object.assign(entry, values); Object.assign(this, values); } });
  const create = key => async (values, q) => { check(q); const entry = { id: `${key}-${state[key].length}`, ...values }; state[key].push(entry); return row(entry); };
  const db = {
    product: { findOne: async q => { locked(q); return { id: A, category_id: C, name: 'Latte', price: 25000 }; } },
    category: { findOne: async q => { locked(q); assert.equal(q.where.merchant_id, M); return foreign ? null : { id: C }; } },
    addon: { findOne: async q => { locked(q); assert.equal(q.where.product_id, A); return addonForeign ? null : { id: B, name: 'Oat', price: 5000 }; } },
    tax: { findAll: async q => { locked(q); assert.equal(q.where.merchant_id, M); return [{ id: C, name: 'Tax', percentage: 10 }]; } },
    discount: { findOne: async q => { locked(q); assert.equal(q.where.merchant_id, M); return activeDiscount(10, q.where.id); } },
    transaction: { create: create('orders'), findOne: async q => { locked(q); const record = state.orders.find(o => o.id === q.where.id); return record ? row(record) : null; } },
    transaction_product: { create: create('lines') },
    transaction_product_addon: { create: create('addons') },
    transaction_tax: { create: create('taxes') },
    transaction_discount: { create: create('discounts'), destroy: async q => { check(q); state.discounts = state.discounts.filter(d => d.transaction_id !== q.where.transaction_id); } },
    receipt: { create: async (...args) => { if (receiptError) throw new Error('receipt failure'); return create('receipts')(...args); }, findOne: async q => { check(q); return state.receipts.find(r => r.transaction_id === q.where.transaction_id); } },
    merchant: { findByPk: async (id, q) => { check(q); return { merchant_name: 'Coffee' }; } },
  };
  const stubs = { '../models': db, './db': { dbTransaction: async fn => { const before = structuredClone(state); try { return await fn(t); } catch (e) { state = before; throw e; } } }, './inventory': { lockMerchant: async (account, id, tx) => { assert.equal(tx, t); if (!account.merchant.some(m => m.id === id)) throw error(404); return { merchant_name: 'Coffee' }; } }, './tenantScope': { denied: () => error(404), findOwned: async (account, model, id) => { const o = state.orders.find(o => o.id === id && account.merchant.some(m => m.id === o.merchant_id)); if (!o) throw error(404); return o; } } };
  const orders = load('../../utils/cashierOrder', stubs);
  const account = { id: 'staff', merchant: [{ id: M }] };
  const createOrder = () => orders.createOrder(account, M, { customer_name: 'Demo', order_type: 'dine_in', products: [{ id: A, name: 'Fake', price: 1, qty: 2, addons: [{ id: B, qty: 2, price: 0 }] }] });
  return { orders, account, createOrder, state: () => state };
}
test('money rejects fractions, negative values, coercion and integer overflow', () => {
  for (const value of [-1, 1.5, '', null, true, '1e3', 2147483648]) assert.throws(() => money.integer(value), { status: 422 });
  assert.throws(() => money.multiply(2147483647, 2), { status: 422 });
  assert.equal(money.integer('0'), 0);
});
test('normalize order ignores client prices and permits separate variants of a product', () => {
  const entries = money.normalizeOrder([{ id: A, price: 1, qty: 1, addons: [{ id: B, qty: 1, price: 0 }] }, { id: A, qty: 2 }]);
  assert.deepEqual(entries, [{ id: A, qty: 1, addons: [{ id: B, qty: 1 }] }, { id: A, qty: 2, addons: [] }]);
});
test('reject malformed, oversized and duplicate addons', () => {
  for (const items of [[], [{ id: A, qty: 0 }], [{ id: A, qty: 1, addons: null }], [{ id: A, qty: 1, addons: [{ id: B, qty: 1 }, { id: B, qty: 1 }] }], [{ id: 'bad', qty: 1 }]]) assert.throws(() => money.normalizeOrder(items), { status: 422 });
});
test('round tax per component to whole Rupiah, half up', () => {
  assert.equal(money.percent(105, 10), 11);
  assert.equal(money.orderTotals([line], [{ id: A, percentage: 10 }]).total, 28601);
});
test('discounts reject duplicates, invalid dates, excessive combined rates', () => {
  assert.throws(() => money.discountIds([{ id: A }, { id: A }]), { status: 422 });
  assert.throws(() => money.discountTotals({ subtotal: 100, total_tax: 10 }, [activeDiscount(60), activeDiscount(60, B)], new Date()), { status: 422 });
  assert.throws(() => money.discountTotals({ subtotal: 100, total_tax: 10 }, [{ ...activeDiscount(10), end_date: '2021-01-01' }], new Date()), { status: 422 });
});
test('discount applied to original subtotal while original taxes remain unchanged', () => {
  const result = money.discountTotals({ subtotal: 10000, total_tax: 1000, total: 9000 }, [activeDiscount(10)], new Date());
  assert.equal(result.total, 10000); assert.equal(result.total_discount, 1000);
});
test('cash change and external payment amount are verified; COD remains pending', () => {
  assert.equal(money.paymentValues('cash', 20000, 15000).return_amount, 5000);
  assert.equal(money.paymentValues('cod', undefined, 15000).status_payment, 'pending');
  for (const [type, amount] of [['cash', 14999], ['e_wallet', 16000], ['credit_card', undefined], ['cod', 1]]) assert.throws(() => money.paymentValues(type, amount, 15000), { status: 422 });
});
test('recap sums quantities and net settlement rather than cash tender', () => {
  const result = money.summarize([{ status_payment: 'settlement', payment_type: 'cash', total: 15000, payment_amount: 20000, total_tax: 1000, total_discount: 0 }, { status_payment: 'settlement', payment_type: 'e_wallet', total: 20000, total_tax: 0, total_discount: 2000 }], [{ qty: 4 }, { qty: 2 }]);
  assert.equal(result.total_product, 6); assert.equal(result.total_income, 35000); assert.equal(result.payments.cash, 15000); assert.equal(result.payments.e_wallet, 20000);
  assert.throws(() => money.summarize([{ status_payment: 'pending', payment_type: 'cod' }], []), { status: 409 });
});
test('order numbers are unique in a single burst and bounded in length', () => {
  const values = Array.from({ length: 1000 }, () => generateOrderId('Test Coffee Shop'));
  assert.equal(new Set(values).size, values.length); assert.ok(values.every(v => v.length < 60));
});
test('pagination remains bounded', () => {
  assert.deepEqual(pagination({ page: '2', limit: '20' }), { page: 2, limit: 20, offset: 20 });
  assert.throws(() => pagination({ limit: 101 }), { status: 422 });
});
test('persisted order and snapshot use database prices despite manipulated client prices', async () => {
  const f = fixture(); const result = await f.createOrder();
  assert.equal(result.subtotal, 60000); assert.equal(result.total_tax, 6000); assert.equal(result.total, 66000);
  assert.equal(result.products[0].price, 25000); assert.equal(result.products[0].addons[0].price, 5000);
  assert.equal(f.state().lines[0].subtotal, 50000); assert.equal(f.state().addons[0].subtotal, 10000);
});
test('foreign merchant product or wrong product addon cannot be ordered', async () => {
  for (const flags of [{ foreign: true }, { addonForeign: true }]) { const f = fixture(flags); await assert.rejects(f.createOrder(), { status: 404 }); assert.equal(f.state().orders.length, 0); }
});
test('receipt creation failure rolls back order, tax and all line items', async () => {
  const f = fixture({ receiptError: true }); await assert.rejects(f.createOrder(), /receipt failure/);
  assert.ok(Object.values(f.state()).every(rows => rows.length === 0));
});
test('COD discount reconfirmation replaces records; settlement only succeeds once', async () => {
  const f = fixture(); const order = await f.createOrder(); const id = order.transaction_id;
  const discounts = [{ id: C }];
  await f.orders.confirmPayment(f.account, id, { payment_type: 'cod', discounts });
  await f.orders.confirmPayment(f.account, id, { payment_type: 'cod', discounts });
  assert.equal(f.state().discounts.length, 1); assert.equal(f.state().orders[0].total, 60000);
  const paid = await f.orders.confirmPayment(f.account, id, { payment_type: 'cash', payment_amount: 60000, discounts });
  assert.equal(paid.status_payment, 'settlement'); assert.ok(paid.settled_at instanceof Date);
  await assert.rejects(f.orders.confirmPayment(f.account, id, { payment_type: 'cash', payment_amount: 60000, discounts }), { status: 409 });
  await assert.rejects(f.orders.updatePayment(f.account, id, { status_payment: 'failure' }), { status: 409 });
});
test('invalid payment leaves pending order and discounts unchanged', async () => {
  const f = fixture(); const order = await f.createOrder(); const before = structuredClone(f.state());
  await assert.rejects(f.orders.confirmPayment(f.account, order.transaction_id, { payment_type: 'cash', payment_amount: 1, discounts: [{ id: C }] }), { status: 422 });
  assert.deepEqual(f.state(), before);
});
test('foreign account cannot settle and status-only COD cannot fabricate payment', async () => {
  const f = fixture(); const order = await f.createOrder();
  await assert.rejects(f.orders.updatePayment({ merchant: [{ id: X }] }, order.transaction_id, { status_payment: 'failure' }), { status: 404 });
  await assert.rejects(f.orders.updatePayment(f.account, order.transaction_id, { status_payment: 'settlement' }), { status: 422 });
});
test('recap rejects open/future and zero-duration windows', () => {
  const { validateWindow } = load('../../utils/cashierRecap', { '../models': {}, sequelize: { Op: {} }, './db': {}, './inventory': {}, './tenantScope': {} });
  const a = new Date('2025-01-01T00:00:00Z'), b = new Date('2025-01-01T01:00:00Z');
  assert.doesNotThrow(() => validateWindow(a, b, b));
  assert.throws(() => validateWindow(a, a, b), { status: 422 });
  assert.throws(() => validateWindow(a, b, a), { status: 422 });
});
