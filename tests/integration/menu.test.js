const request = require('supertest');
const { randomUUID } = require('node:crypto');
require('../setup/guard').assertTestDatabase();
const db = require('../../models');
const app = require('../../app');
let a, b, previous;
async function fixture() {
  const key = randomUUID();
  const merchant = await db.merchant.create({ merchant_name: key, merchant_type: 'Main', logo: 'fixture.png', address: 'Test' });
  const category = await db.category.create({ merchant_id: merchant.id, name: 'Coffee', unique_id: `${merchant.id}|Coffee` });
  const product = await db.product.create({ category_id: category.id, name: 'Latte', price: 25000, recipe: 'Internal recipe' });
  await db.addon.create({ product_id: product.id, name: 'Oat milk', type: 'milk', price: 5000 });
  return { merchant, category, product };
}
beforeAll(async () => {
  previous = process.env.PUBLIC_MENU_MERCHANT_IDS;
  a = await fixture(); b = await fixture();
  process.env.PUBLIC_MENU_MERCHANT_IDS = a.merchant.id;
});
afterAll(async () => {
  if (previous === undefined) delete process.env.PUBLIC_MENU_MERCHANT_IDS;
  else process.env.PUBLIC_MENU_MERCHANT_IDS = previous;
  await db.sequelize.close();
});
test('only explicitly enabled merchant menu is public', async () => {
  const res = await request(app).get('/v1/menu/categories').set('x-merchant-id', a.merchant.id);
  expect(res.status).toBe(200);
  expect(res.body.data.map(row => row.id)).toEqual([a.category.id]);
  expect((await request(app).get('/v1/menu/categories').set('x-merchant-id', b.merchant.id)).status).toBe(404);
});
test('public menu product has milk addon but no private recipe', async () => {
  const res = await request(app).get('/v1/menu/products').set('x-merchant-id', a.merchant.id);
  expect(res.status).toBe(200);
  expect(res.body.data.map(row => row.id)).toEqual([a.product.id]);
  expect(res.body.data[0].recipe).toBeUndefined();
  expect(res.body.data[0].addons[0].type).toBe('milk');
});
test('public detail rejects foreign product and deleted catalog', async () => {
  expect((await request(app).get(`/v1/menu/products/${b.product.id}`).set('x-merchant-id', a.merchant.id)).status).toBe(404);
  await a.category.update({ deletedAt: new Date() });
  try { expect((await request(app).get(`/v1/menu/products/${a.product.id}`).set('x-merchant-id', a.merchant.id)).status).toBe(404); }
  finally { await a.category.update({ deletedAt: null }); }
});
test('staff catalog remains protected and health check returns readiness', async () => {
  expect((await request(app).get('/v1/product').set('x-merchant-id', a.merchant.id)).status).toBe(401);
  expect((await request(app).get('/health')).status).toBe(200);
});
