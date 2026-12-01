// Requires disposable local database and applied migrations. No external payments or email.
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');
const { assertTestDatabase } = require('../setup/guard');
assertTestDatabase();
const db = require('../../models');
const app = require('../../app');

async function fixture(name) {
  const key = `${name}-${randomUUID().slice(0, 8)}`;
  const merchant = await db.merchant.create({ merchant_name: key, logo: 'fixture.png', address: 'Test fixture', merchant_type: 'Main' });
  const account = await db.user.create({ userName: key, firstName: 'Fixture', lastName: 'Owner', email: `${key}@example.invalid`, password: await bcrypt.hash('fixture-only-password', 10) });
  const ownerRole = await db.role.findOne({ where: { role_name: 'Owner' } });
  await account.addRole(ownerRole.id);
  await account.addMerchant(merchant.id);
  const plan = await db.subscribe.create({ name: key, price: 100, duration_in_days: 30, code_duration: '30 days', summary: 'fixture', description: 'fixture', image_path: 'fixture.png', merchant_limit: 1 });
  const subscription = await db.subscribe_exist.create({ subscribe_id: plan.id, start_date: new Date(), end_date: new Date(Date.now() + 86400000), order_id: key, payment_type: 'test', transaction_status: 'settlement', gross_amount: 100 });
  await db.user_subscribe_exist.create({ user_id: account.id, subscribe_exist_id: subscription.id });
  const category = await db.category.create({ name: 'Fixture category', merchant_id: merchant.id, unique_id: `${merchant.id}|Fixture category` });
  return { merchant, account, category, subscription, key };
}
async function login(fixture) {
  const res = await request(app).post('/v1/auth/login').send({ userName: fixture.key, password: 'fixture-only-password' });
  expect(res.status).toBe(200);
  const cookie = res.headers['set-cookie'].find(c => c.startsWith('refreshToken=')).split(';')[0];
  return { access: res.body.data.token, cookie };
}

describe('Phase 01B foundation regression', () => {
  let a, b, session;
  beforeAll(async () => { a = await fixture('tenant-a'); b = await fixture('tenant-b'); session = await login(a); });
  afterAll(async () => { await db.sequelize.close(); });
  test('unauthenticated tenant catalog is denied', async () => {
    expect((await request(app).get('/v1/category').set('x-merchant-id', a.merchant.id)).status).toBe(401);
  });
  test('own catalog accessible; other merchant denied', async () => {
    const res = await request(app).get('/v1/category').set('Authorization', `Bearer ${session.access}`).set('x-merchant-id', a.merchant.id);
    expect(res.status).toBe(200);
    expect(res.body.data.map(x => x.id)).toContain(a.category.id);
    expect(res.body.data.map(x => x.id)).not.toContain(b.category.id);
    expect((await request(app).get('/v1/category').set('Authorization', `Bearer ${session.access}`).set('x-merchant-id', b.merchant.id)).status).toBe(404);
  });
  test('other tenant record cannot be deleted using its ID', async () => {
    const res = await request(app).delete(`/v1/category/${b.category.id}`).set('Authorization', `Bearer ${session.access}`);
    expect(res.status).toBe(404);
    await b.category.reload();
    expect(b.category.deletedAt).toBeNull();
  });
  test('cookie-only refresh recovers the session', async () => {
    const res = await request(app).post('/v1/auth/refresh').set('Cookie', session.cookie);
    expect(res.status).toBe(200);
    expect(typeof res.body.data.token).toBe('string');
  });
  test('membership changes are reflected without logging in again', async () => {
    await a.account.removeMerchant(a.merchant.id);
    try {
      const res = await request(app).get('/v1/category').set('Authorization', `Bearer ${session.access}`).set('x-merchant-id', a.merchant.id);
      expect(res.status).toBe(403);
    } finally { await a.account.addMerchant(a.merchant.id); }
  });
  test('logout revokes the cookie and existing access token', async () => {
    expect((await request(app).delete('/v1/auth/logout').set('Authorization', `Bearer ${session.access}`)).status).toBe(200);
    expect((await request(app).post('/v1/auth/refresh').set('Cookie', session.cookie)).status).toBe(401);
    expect((await request(app).get('/v1/auth/me').set('Authorization', `Bearer ${session.access}`)).status).toBe(401);
  });
});
