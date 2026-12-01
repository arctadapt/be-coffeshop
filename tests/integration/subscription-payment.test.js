// Disposable migrated PostgreSQL only. All Midtrans responses are synthetic.
const { randomUUID } = require('node:crypto');
require('../setup/guard').assertTestDatabase();
jest.mock('../../utils/midtrans', () => ({ createTransaction: jest.fn(), getTransactionStatus: jest.fn() }));
const db = require('../../models');
const gateway = require('../../utils/midtrans');
const payments = require('../../utils/subscriptionPayment');
async function fixture() {
  const key = randomUUID();
  const ownerRole = await db.role.findOne({ where: { role_name: 'Owner' } });
  const owner = await db.user.create({ userName: key, firstName: 'Test', lastName: 'Owner', email: `${key}@example.invalid`, password: 'fixture-not-used-for-login' });
  await owner.addRole(ownerRole.id);
  const plan = await db.subscribe.create({ name: key, price: 150000, duration_in_days: 30, code_duration: '30 days', summary: 'Fixture', description: 'Fixture', image_path: 'fixture.png', merchant_limit: 3 });
  const entitlement = await db.subscribe_exist.create({ subscribe_id: plan.id, start_date: new Date(), end_date: new Date(Date.now() + 10 * 86400000), order_id: key, transaction_status: 'settlement', gross_amount: 150000, merchant_limit_snapshot: 3 });
  await db.user_subscribe_exist.create({ user_id: owner.id, subscribe_exist_id: entitlement.id });
  return { owner, plan, entitlement, checkout: () => payments.createCheckout({ id: owner.id }, plan.id) };
}
describe('Subscription lifecycle (PostgreSQL with mocked gateway)', () => {
  beforeEach(() => { jest.clearAllMocks(); gateway.createTransaction.mockResolvedValue({ token: 'fixture', redirect_url: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/fixture' }); gateway.getTransactionStatus.mockImplementation(async order_id => ({ order_id, gross_amount: '150000.00', transaction_status: 'settlement', currency: 'IDR' })); });
  afterAll(async () => db.sequelize.close());
  test('parallel checkout calls create exactly one provider order', async () => {
    const f = await fixture();
    const results = await Promise.allSettled([f.checkout(), f.checkout()]);
    expect(results.some(result => result.status === 'fulfilled')).toBe(true);
    expect(gateway.createTransaction).toHaveBeenCalledTimes(1);
    expect(await db.subscription_payment.count({ where: { subscribe_exist_id: f.entitlement.id } })).toBe(1);
    expect((await f.entitlement.reload()).transaction_status).toBe('settlement');
  });
  test('parallel verified callbacks extend only once using snapshot duration', async () => {
    const f = await fixture(); const checkout = await f.checkout(); const end = f.entitlement.end_date.getTime();
    await f.plan.update({ duration_in_days: 90, merchant_limit: 9, price: 300000 });
    await Promise.all([payments.processNotification(checkout.orderId), payments.processNotification(checkout.orderId)]);
    await f.entitlement.reload();
    expect(f.entitlement.end_date.getTime()).toBe(end + 30 * 86400000);
    expect(f.entitlement.merchant_limit_snapshot).toBe(3);
  });
  test('mismatched provider amount never mutates active subscription', async () => {
    const f = await fixture(); const checkout = await f.checkout(); const end = f.entitlement.end_date.getTime();
    gateway.getTransactionStatus.mockResolvedValue({ order_id: checkout.orderId, gross_amount: '1.00', transaction_status: 'settlement' });
    await expect(payments.processNotification(checkout.orderId)).rejects.toMatchObject({ status: 422 });
    expect((await f.entitlement.reload()).end_date.getTime()).toBe(end);
  });
  test('another owner cannot reconcile or discover foreign payment', async () => {
    const a = await fixture(), b = await fixture(); const checkout = await a.checkout();
    await expect(payments.reconcileCheckout({ id: b.owner.id }, checkout.orderId)).rejects.toMatchObject({ status: 404 });
    expect((await payments.listCheckouts({ id: b.owner.id })).map(row => row.order_id)).not.toContain(checkout.orderId);
  });
});
