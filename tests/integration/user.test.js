const request = require('supertest');
const app = require('../../app');
const { testAuth } = require('../helpers/testAuth');
const {
  seedMerchant,
  seedUserWithRole,
  deleteTableRecord,
  seedSubscribe,
  getRole,
} = require('../helpers/database');
const { generateAccessToken } = require('../helpers/jwt');
const { expectStandardResponse } = require('../helpers/ExpectStandarResponse');
const db = require('../../models');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const { v4 } = require('uuid');

describe('USER API', () => {
  let newMerchant,
    newSubscribe,
    adminUser,
    adminToken,
    ownerUser,
    ownerToken,
    storeStaffRole, staff, staffToDelete, extraMerchant;

  beforeAll(async () => {
    // create super admin
    adminUser = await seedUserWithRole({ rolename: 'Super Admin' });
    adminToken = await generateAccessToken(adminUser.result);

    // create owner
    newMerchant = await seedMerchant();
    newSubscribe = await seedSubscribe();
    ownerUser = await seedUserWithRole({
      rolename: 'Owner',
      merchant: newMerchant,
      subscribe: newSubscribe,
    });
    ownerToken = await generateAccessToken(ownerUser.result);

    // get Store Staff Role
    storeStaffRole = await getRole('Store Staff');
    staff = await seedUserWithRole({rolename:'Store Staff', merchant:newMerchant, subscribe:newSubscribe});
    staffToDelete = await seedUserWithRole({rolename:'Warehouse Staff', merchant:newMerchant, subscribe:newSubscribe});
    extraMerchant = await db.merchant.create({merchant_name:'Second branch',logo:'test',address:'test',merchant_type:'Main'});
    await ownerUser.result.addMerchant(extraMerchant.id);
  });

  afterAll(async () => {
    await deleteTableRecord(['user', 'merchant', 'subscribe']);
    await db.sequelize.close();
  });

  describe('GET /user/roles', () => {
    testAuth({
      app,
      endpoint: '/v1/user/roles',
      method: 'get',
      userToken: () => adminToken,
    });

    test('should get all roles', async () => {
      const res = await request(app)
        .get('/v1/user/roles')
        .set('Authorization', `Bearer ${ownerToken}`);

      expectStandardResponse(res, {
        status: 200,
        message: 'Get all roles successfully',
        data: expect.arrayContaining([
          expect.objectContaining({
            id: expect.any(String),
            role_name: expect.any(String),
          }),
        ]),
        errors: [],
      });
    });
  });

  describe('POST /user', () => {
    testAuth({
      app,
      endpoint: '/v1/user',
      method: 'post',
      userToken: () => adminToken,
    });

    test('should fail if required fields are missing', async () => {
      const res = await request(app)
        .post('/v1/user')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('userName', '')
        .field('firstName', '')
        .field('lastName', '')
        .field('email', '')
        .field('password', '')
        .field('roleId', '')
        .attach('photo', '');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: expect.any(String),
            path: expect.any(String),
            location: expect.any(String),
          }),
        ]),
      });
    });

    test('should fail if duplicate email and username', async () => {
      const res = await request(app)
        .post('/v1/user')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('userName', ownerUser.result.userName)
        .field('email', ownerUser.result.email);

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field', path: 'email',
          }),
          expect.objectContaining({
            msg: 'Invalid field', path: 'userName',
          }),
        ]),
      });
    });

    test('should fail if roleId not found', async () => {
      const res = await request(app)
        .post('/v1/user')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('userName', 'test')
        .field('firstName', 'test')
        .field('lastName', 'test')
        .field('email', 'new-staff@example.invalid')
        .field('password', 'fixture-password')
        .field('roleId', v4())
        .attach('photo', '');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field', path: 'roleId',
          }),
        ]),
      });
    });

    test('should fail if file type is invalid', async () => {
      const res = await request(app)
        .post('/v1/user')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('userName', 'test')
        .field('firstName', 'test')
        .field('lastName', 'test')
        .field('email', 'new-staff@example.invalid')
        .field('password', 'fixture-password')
        .field('roleId', storeStaffRole.id)
        .attach('photo', Buffer.from('invalid image'), 'bad.png');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field', path: 'photo',
          }),
        ]),
      });
    });

    test('should success', async () => {
      const res = await request(app)
        .post('/v1/user')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('userName', 'test')
        .field('firstName', 'test')
        .field('lastName', 'test')
        .field('email', 'test@example.com')
        .field('password', '123456')
        .field('roleId', storeStaffRole.id)
        .attach('photo', png, 'fixture.png');

      expectStandardResponse(res, {
        status: 201,
        message: 'User created successfully',
        data: expect.objectContaining({
          id: expect.any(String),
          userName: expect.any(String),
          firstName: expect.any(String),
          lastName: expect.any(String),
          email: expect.any(String),
        }),
        errors: [],
      });
    });
  });

  describe('GET /user', () => {
    testAuth({
      app,
      endpoint: '/v1/user',
      method: 'get',
      userToken: () => adminToken,
    });

    test('should get all users', async () => {
      const res = await request(app)
        .get('/v1/user')
        .set('Authorization', `Bearer ${ownerToken}`);

      expectStandardResponse(res, {
        status: 200,
        message: 'Get all users successfully',
        data: expect.arrayContaining([
          expect.objectContaining({
            id: expect.any(String),
            userName: expect.any(String),
            firstName: expect.any(String),
            lastName: expect.any(String),
            email: expect.any(String),
          }),
        ]),
        errors: [],
      });
    });
  });

  describe('GET /user/:id', () => {
    testAuth({
      app,
      endpoint: '/v1/user/:id',
      method: 'get',
      userToken: () => adminToken,
    });

    test('should fail if user not found', async () => {
      const res = await request(app)
        .get(`/v1/user/${v4()}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expectStandardResponse(res, {
        status: 404,
        message: 'Resource not found',
        data: [],
        errors: [],
      });
    });

    test('owner is not a manageable staff account', async () => {
      const res = await request(app).get('/v1/user/'+ownerUser.result.id).set('Authorization','Bearer '+ownerToken);
      expect(res.status).toBe(404);
    });

    test('should get user by id', async () => {
      const res = await request(app)
        .get(`/v1/user/${staff.result.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expectStandardResponse(res, {
        status: 200,
        message: 'Get user successfully',
        data: expect.objectContaining({
          id: expect.any(String),
          userName: expect.any(String),
          firstName: expect.any(String),
          lastName: expect.any(String),
          email: expect.any(String),
        }),
        errors: [],
      });
    });
  });

  describe('PUT /user/:id', () => {
    testAuth({
      app,
      endpoint: '/v1/user/:id',
      method: 'put',
      userToken: () => adminToken,
    });

    test('should fail if user not found', async () => {
      const res = await request(app)
        .put(`/v1/user/${v4()}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expectStandardResponse(res, {
        status: 404,
        message: 'Resource not found',
        data: [],
        errors: [],
      });
    });

    test('should fail if duplicate email and username', async () => {
      const res = await request(app)
        .put(`/v1/user/${staff.result.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('userName', adminUser.result.userName)
        .field('email', adminUser.result.email);

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field', path: 'email',
          }),
          expect.objectContaining({
            msg: 'Invalid field', path: 'userName',
          }),
        ]),
      });
    });

    test('should fail if roleId not found', async () => {
      const res = await request(app)
        .put(`/v1/user/${staff.result.id}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('roleId', v4());

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field', path: 'roleId',
          }),
        ]),
      });
    });
  });

  describe('DELETE /user/:id', () => {
    testAuth({
      app,
      endpoint: '/v1/user/:id',
      method: 'delete',
      userToken: () => adminToken,
    });

    test('should fail if user not found', async () => {
      const res = await request(app)
        .delete(`/v1/user/${v4()}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expectStandardResponse(res, {
        status: 404,
        message: 'Resource not found',
        data: [],
        errors: [],
      });
    });

    test('should delete user by id', async () => {
      const res = await request(app)
        .delete(`/v1/user/${staffToDelete.result.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expectStandardResponse(res, {
        status: 200,
        message: 'User deleted successfully',
        data: expect.objectContaining({
          id: expect.any(String),
          userName: expect.any(String),
          firstName: expect.any(String),
          lastName: expect.any(String),
          email: expect.any(String),
        }),
        errors: [],
      });
    });
  });

  describe('POST /user/assign-merchant', () => {
    testAuth({
      app,
      endpoint: '/v1/user/assign-merchant',
      method: 'post',
      userToken: () => adminToken,
    });

    test('should fail if user or merchant not found', async () => {
      const res = await request(app)
        .post(`/v1/user/assign-merchant`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ merchantId: v4(), userId: v4() });
      expect(res.status).toBe(404);
      expect(res.body.message).toBe('Resource not found');
    });

    test('should assign merchant to user', async () => {
      const res = await request(app)
        .post(`/v1/user/assign-merchant`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          merchantId: extraMerchant.id,
          userId: staff.result.id,
        });

      expectStandardResponse(res, {
        status: 200,
        message: 'Merchant assigned successfully',
        data: expect.objectContaining({
          id: expect.any(String),
          userName: expect.any(String),
          firstName: expect.any(String),
          lastName: expect.any(String),
          email: expect.any(String),
        }),
        errors: [],
      });
      const memberships=await staff.result.getMerchants();
      expect(memberships.map(m=>m.id)).toContain(extraMerchant.id);
    });
  });
});
