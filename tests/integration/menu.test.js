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

test('bestseller curation is merchant-scoped, ordered and protected from customers', async () => {
 const keys=['CUSTOMER_SANDBOX_PUBLIC_ONLY','CUSTOMER_SANDBOX_MENU_ADMIN_KEY','CUSTOMER_QRIS_SANDBOX_ENABLED','MIDTRANS_ENV'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{CUSTOMER_SANDBOX_PUBLIC_ONLY:'true',CUSTOMER_SANDBOX_MENU_ADMIN_KEY:'fixture-only-menu-admin-key-not-production',CUSTOMER_QRIS_SANDBOX_ENABLED:'true',MIDTRANS_ENV:'sandbox'});
 try {
  const path='/v1/menu/best-sellers';
  const read=()=>request(app).get(path).set('x-merchant-id',a.merchant.id);
  const write=(ids,key)=>request(app).put(path).set('x-merchant-id',a.merchant.id).set('Authorization','Bearer '+key).send({product_ids:ids});
  const key=process.env.CUSTOMER_SANDBOX_MENU_ADMIN_KEY;
  expect((await write([a.product.id],'wrong')).status).toBe(403);
  expect((await write([b.product.id],key)).status).toBe(422);
  expect((await write([a.product.id,a.product.id],key)).status).toBe(422);
  expect((await write([a.product.id],key)).status).toBe(200);
  const featured=await read();
  expect(featured.status).toBe(200);
  expect(featured.body.data.map(p=>p.id)).toEqual([a.product.id]);
  expect(featured.body.data[0].recipe).toBeUndefined();
  expect((await write([],key)).status).toBe(200);
  expect((await read()).body.data).toEqual([]);
 } finally {
  for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}
 }
});

test('demo editors need no shared password and cannot modify another demo or global curation',async()=>{
 const {randomBytes,createHash}=require('node:crypto');
 const keys=['CUSTOMER_SANDBOX_PUBLIC_ONLY','CUSTOMER_QRIS_SANDBOX_ENABLED','MIDTRANS_ENV'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{CUSTOMER_SANDBOX_PUBLIC_ONLY:'true',CUSTOMER_QRIS_SANDBOX_ENABLED:'true',MIDTRANS_ENV:'sandbox'});
 const secret=randomBytes(32).toString('hex'),scope=createHash('sha256').update(secret).digest('hex').slice(0,32);
 const other=randomBytes(16).toString('hex');
 const read=s=>request(app).get('/v1/menu/best-sellers'+(s?'?scope='+s:'')).set('x-merchant-id',a.merchant.id);
 const write=(s,ids,key)=>request(app).put('/v1/menu/demo/best-sellers/'+s).set('x-merchant-id',a.merchant.id).set('Authorization','Bearer '+key).send({product_ids:ids});
 try{
  expect((await write(other,[a.product.id],secret)).status).toBe(403);
  expect((await write(scope,[b.product.id],secret)).status).toBe(422);
  expect((await write(scope,[a.product.id],secret)).status).toBe(200);
  expect((await read(scope)).body.data.map(p=>p.id)).toEqual([a.product.id]);
  expect((await read(other)).body.data).toEqual((await read()).body.data);
  expect((await write(scope,[],secret)).status).toBe(200);
  expect((await read(scope)).body.data).toEqual([]);
 }finally{for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}}
});
