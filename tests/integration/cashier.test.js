// Disposable migrated PostgreSQL only; no payment gateway requests.
const { randomUUID } = require('node:crypto');
require('../setup/guard').assertTestDatabase();
const db = require('../../models');
const orders = require('../../utils/cashierOrder');
const { createRecap } = require('../../utils/cashierRecap');
const { getCurrentDay } = require('../../utils/date');

async function fixture() {
  const key = `cashier-${randomUUID()}`;
  const merchant = await db.merchant.create({ merchant_name: key, logo: 'fixture.png', address: 'Fixture', phone: '000', merchant_type: 'Main' });
  const user = await db.user.create({ userName: key, firstName: 'Test', lastName: 'Fixture', email: `${key}@example.invalid`, password: 'not-a-login-fixture' });
  await user.addMerchant(merchant.id);
  const account = { id: user.id, merchant: [{ id: merchant.id }] };
  const category = await db.category.create({ merchant_id: merchant.id, name: 'Coffee', unique_id: key });
  const product = await db.product.create({ category_id: category.id, name: 'Latte', price: 25000 });
  const addon = await db.addon.create({ product_id: product.id, name: 'Extra', type: 'extra', price: 5000 });
  await db.tax.create({ merchant_id: merchant.id, name: 'Tax', percentage: 10, is_active: true });
  const create = () => orders.createOrder(account, merchant.id, { customer_name: 'Demo', order_type: 'dine_in', products: [{ id: product.id, price: 1, qty: 2, addons: [{ id: addon.id, qty: 2, price: 1 }] }] });
  return { merchant, account, product, addon, create };
}

describe('Cashier transaction invariants (PostgreSQL)', () => {
  afterAll(async () => { await db.sequelize.close(); });
  test('server pricing and immutable line snapshots survive a catalog price change', async () => {
    const f = await fixture(); const created = await f.create();
    expect(created.total).toBe(66000);
    await f.product.update({ name: 'Renamed', price: 90000 });
    const detail = await orders.receiptDetail(await db.transaction.findByPk(created.transaction_id));
    expect(detail.products[0]).toMatchObject({ name: 'Latte', price: 25000, qty: 2 });
  });
  test('only one concurrent payment confirmation succeeds', async () => {
    const f = await fixture(); const order = await f.create();
    const results = await Promise.allSettled([1, 2].map(() => orders.confirmPayment(f.account, order.transaction_id, { payment_type: 'cash', payment_amount: 70000, discounts: [] })));
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected').reason.status).toBe(409);
    expect(await db.transaction.findByPk(order.transaction_id)).toMatchObject({ status_payment: 'settlement', return_amount: 4000 });
  });
  test('cross-merchant product is rejected even with membership in both merchants', async () => {
    const a = await fixture(), b = await fixture();
    const account = { ...a.account, merchant: [...a.account.merchant, ...b.account.merchant] };
    await expect(orders.createOrder(account, a.merchant.id, { customer_name: 'Demo', order_type: 'dine_in', products: [{ id: b.product.id, qty: 1 }] })).rejects.toMatchObject({ status: 404 });
  });
  test('recap counts settlements and quantities; parallel duplicate recaps are rejected', async () => {
    const f = await fixture(); const paid = await f.create(); await f.create();
    await orders.confirmPayment(f.account, paid.transaction_id, { payment_type: 'cash', payment_amount: 70000, discounts: [] });
    // Historical timestamps are synthetic fixture data, never a backfill of real orders.
    const start = new Date(2025, 0, 1, 9), end = new Date(2025, 0, 1, 11);
    await db.transaction.update({ settled_at: new Date(2025, 0, 1, 10) }, { where: { id: paid.transaction_id } });
    await db.master_shift.create({ merchant_id: f.merchant.id, shift_name: 'Fixture', start_time: '08:00', end_time: '12:00', day: getCurrentDay(start), unique_id: randomUUID() });
    const body = { start_date: start.toISOString(), end_date: end.toISOString() };
    const results = await Promise.allSettled([1, 2].map(() => createRecap(f.account, body, f.merchant.id)));
    const successful = results.filter(result => result.status === 'fulfilled');
    expect(successful).toHaveLength(1);
    expect(successful[0].value).toMatchObject({ total_transaction: 1, total_product: 2, total_income: 66000, payments: [{ payment_method: 'cash', amount: 66000 }] });
    expect(results.find(result => result.status === 'rejected').reason.status).toBe(409);
  });
});
