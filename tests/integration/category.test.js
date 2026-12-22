// Regression against the authenticated, tenant-scoped category contract.
require('../setup/guard').assertTestDatabase();
const request = require('supertest');
const app = require('../../app');
const db = require('../../models');
const { seedUserWithRole, seedMerchant, seedCategory, deleteTableRecord } = require('../helpers/database');
const { generateAccessToken } = require('../helpers/jwt');
const { testAuth } = require('../helpers/testAuth');
const { randomUUID } = require('node:crypto');
// Valid PNG fixture; no dependency on filesystem uploads or external storage.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const errField = (res, field) => {
  expect(res.status).toBe(422);
  expect(res.body.errors).toEqual(expect.arrayContaining([expect.objectContaining({path:field,msg:'Invalid field'})]));
};
describe('CATEGORY API', () => {
  let adminToken, ownerToken, merchant, otherMerchant, category, otherCategory, second;
  const own = (method, suffix='') => request(app)[method]('/v1/category'+suffix).set('Authorization','Bearer '+ownerToken);
  beforeAll(async () => {
    const admin=await seedUserWithRole({rolename:'Super Admin'});
    adminToken=await generateAccessToken(admin.result);
    merchant=await seedMerchant();
    otherMerchant=await db.merchant.create({merchant_name:'other-'+randomUUID(),logo:'fixture',address:'fixture',merchant_type:'Main'});
    const owner=await seedUserWithRole({rolename:'Owner',merchant});
    ownerToken=await generateAccessToken(owner.result);
    category=await seedCategory({merchant});
    otherCategory=await seedCategory({merchant:otherMerchant});
    second=await db.category.create({merchant_id:merchant.id,name:'Second category',image_path:'fixture',unique_id:merchant.id+'|Second category'});
  });
  afterAll(async () => {await deleteTableRecord(['user','merchant','category']);await db.sequelize.close();});
  describe('POST /category',()=>{
    testAuth({app,method:'post',endpoint:'/v1/category',userToken:()=>adminToken});
    test('missing merchant fails before body validation',async()=>{expect((await own('post').send({name:'Coffee'})).status).toBe(400);});
    test('empty name rejected within own merchant',async()=>{errField(await own('post').field('merchant_id',merchant.id).field('name','').attach('photo',png,'fixture.png'),'name');});
    test('foreign merchant cannot create category',async()=>{expect((await own('post').field('merchant_id',otherMerchant.id).field('name','Coffee').attach('photo',png,'fixture.png')).status).toBe(404);});
    test('duplicate name is a conflict',async()=>{expect((await own('post').field('merchant_id',merchant.id).field('name',category.name).attach('photo',png,'fixture.png')).status).toBe(409);});
    test('invalid image rejected by signature',async()=>{errField(await own('post').field('merchant_id',merchant.id).field('name','Coffee').attach('photo',Buffer.from('not an image'),'bad.png'),'photo');});
    test('valid category persisted for own merchant',async()=>{const res=await own('post').field('merchant_id',merchant.id).field('name','Coffee').attach('photo',png,'fixture.png');expect(res.status).toBe(200);expect(res.body.data).toMatchObject({name:'Coffee',merchant_id:merchant.id});expect(await db.category.findByPk(res.body.data.id)).not.toBeNull();});
  });
  describe('GET /category',()=>{
    test('anonymous catalog is denied',async()=>{expect((await request(app).get('/v1/category').set('x-merchant-id',merchant.id)).status).toBe(401);});
    test('authenticated request needs merchant header',async()=>{expect((await own('get')).status).toBe(400);});
    test('foreign merchant is not visible',async()=>{expect((await own('get').set('x-merchant-id',otherMerchant.id)).status).toBe(404);});
    test('own list excludes other tenant',async()=>{const res=await own('get').set('x-merchant-id',merchant.id);expect(res.status).toBe(200);expect(res.body.data.map(c=>c.id)).toContain(category.id);expect(res.body.data.map(c=>c.id)).not.toContain(otherCategory.id);});
  });
  describe('PUT /category/:id',()=>{
    testAuth({app,method:'put',endpoint:'/v1/category/:id',userToken:()=>adminToken});
    test('invalid name rejected on real resource',async()=>{errField(await own('put','/'+category.id).send({name:''}),'name');});
    test('cross-tenant resource cannot be updated',async()=>{expect((await own('put','/'+otherCategory.id).send({name:'Unauthorized'})).status).toBe(404);await otherCategory.reload();expect(otherCategory.name).toBe('test');});
    test('cannot move category to another merchant',async()=>{expect((await own('put','/'+category.id).send({merchant_id:otherMerchant.id,name:'Coffee'})).status).toBe(404);});
    test('duplicate name conflict on distinct resource',async()=>{expect((await own('put','/'+second.id).send({name:category.name})).status).toBe(409);});
    test('updates owned category',async()=>{const res=await own('put','/'+second.id).send({name:'Updated category'});expect(res.status).toBe(200);await second.reload();expect(second.name).toBe('Updated category');});
  });
  describe('DELETE /category/:id',()=>{
    testAuth({app,method:'delete',endpoint:'/v1/category/:id',userToken:()=>adminToken});
    test('invalid UUID rejected',async()=>{expect((await own('delete','/invalid-id')).status).toBe(400);});
    test('unknown resource denied',async()=>{expect((await own('delete','/'+randomUUID())).status).toBe(404);});
    test('foreign resource denied without mutation',async()=>{expect((await own('delete','/'+otherCategory.id)).status).toBe(404);await otherCategory.reload();expect(otherCategory.deletedAt).toBeNull();});
    test('soft deletes owned resource',async()=>{const res=await own('delete','/'+category.id);expect(res.status).toBe(200);expect(res.body.data.id).toBe(category.id);await category.reload();expect(category.deletedAt).not.toBeNull();});
  });
});
