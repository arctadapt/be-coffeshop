const request = require('supertest');
const app = require('../../app');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const db = require('../../models');
const {
  deleteTableRecord,
  seedUserWithRole,
  seedSubscribe,
} = require('../helpers/database');
const { generateAccessToken } = require('../helpers/jwt');
const { expectStandardResponse } = require('../helpers/ExpectStandarResponse');
const { testAuth } = require('../helpers/testAuth');
const { v4 } = require('uuid');

describe('SUBSCTIPTION API', () => {
  let adminUser, adminToken, ownerUser, ownerToken, subscribeData;

  beforeAll(async () => {
    adminUser = await seedUserWithRole({ rolename: 'Super Admin' });
    adminToken = await generateAccessToken(adminUser.result);
    ownerUser = await seedUserWithRole({ rolename: 'Owner' });
    ownerToken = await generateAccessToken(ownerUser.result);
    subscribeData = await seedSubscribe();
  });

  afterAll(async () => {
    await deleteTableRecord(['user', 'subscribe']);
    await db.sequelize.close();
  });

  describe('POST /subscription', () => {
    test('should fail if required fields are missing', async () => {
      const res = await request(app)
        .post('/v1/subscription')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});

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

    test('should fail without token', async () => {
      const res = await request(app)
        .post('/v1/subscription')
        .send({ name: 'Tanpa Token' });

      expectStandardResponse(res, {
        status: 401,
        message: 'Authentication required or session expired',
        data: [],
        errors: [],
      });
    });

    test('should fail if image is invalid file type', async () => {
      const res = await request(app)
        .post('/v1/subscription')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('Content-Type', 'multipart/form-data')
        .attach('image', Buffer.from('not an image'), 'invalid.png');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field',
            path: 'image',
            location: 'body',
          }),
        ]),
      });
    });

    test('should reject an invalid session', async () => {
      const res = await request(app)
        .post('/v1/subscription')
        .set('Authorization', `Bearer wkwkwk`)
        .send({ name: 'Coba User Biasa' });

      expectStandardResponse(res, {
        status: 401,
        message: 'Authentication required or session expired',
        data: [],
        errors: [],
      });
    });

    test('should create new subscription', async () => {
      const res = await request(app)
        .post('/v1/subscription')
        .set('Authorization', `Bearer ${adminToken}`)
        .set('Content-Type', 'multipart/form-data')
        .field('name', 'Paket Premium')
        .field('price', 100000)
        .field('duration_in_days', 30)
        .field('code_duration', '1 Bulan')
        .field('summary', 'Paket Premium')
        .field('description', 'Paket Premium')
        .field('merchant_limit', 5)
        .attach('image', png, 'fixture.png');

      expectStandardResponse(res, {
        status: 201,
        message: 'Subscribe created successfully',
        data: expect.objectContaining({
          name: expect.any(String),
          price: expect.any(Number),
          duration_in_days: expect.any(Number),
          code_duration: expect.any(String),
          summary: expect.any(String),
          description: expect.any(String),
          merchant_limit: 5,
        }),
        errors: [],
      });
    });
  });

  describe('GET /subscription', () => {
    test('should get all subscriptions', async () => {
      const res = await request(app).get('/v1/subscription');

      expectStandardResponse(res, {
        status: 200,
        message: 'Get all subscribes successfully',
        data: expect.arrayContaining([
          expect.objectContaining({
            name: expect.any(String),
            price: expect.any(Number),
            duration_in_days: expect.any(Number),
            code_duration: expect.any(String),
            summary: expect.any(String),
            description: expect.any(String),
          }),
        ]),
        errors: [],
      });
    });
  });

  describe('DELETE /subscription/:id', () => {
    testAuth({
      app,
      endpoint: '/v1/subscription/:id',
      method: 'delete',
      userToken: () => ownerToken,
    });

    test('should fail if params id is invalid', async () => {
      const res = await request(app)
        .delete('/v1/subscription/invalid-id')
        .set('Authorization', `Bearer ${adminToken}`);

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field', path: 'id',
          }),
        ]),
      });
    });

    test('should fail if subscription not found', async () => {
      const res = await request(app)
        .delete(`/v1/subscription/${v4()}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field', path: 'id',
          }),
        ]),
      });
    });

    test('should delete subscription', async () => {
      const res = await request(app)
        .delete(`/v1/subscription/${subscribeData.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expectStandardResponse(res, {
        status: 200,
        message: 'Subscribe deleted successfully',
        data: expect.objectContaining({
          id: expect.any(String),
          name: expect.any(String),
          price: expect.any(Number),
          duration_in_days: expect.any(Number),
          code_duration: expect.any(String),
          summary: expect.any(String),
          description: expect.any(String),
          image_path: expect.any(String),
        }),
        errors: [],
      });
    });
  });

  describe('PUT /subscription/:id', () => {
    testAuth({
      app,
      endpoint: '/v1/subscription/:id',
      method: 'put',
      userToken: () => ownerToken,
    });

    test('should fail if params id is invalid', async () => {
      const res = await request(app)
        .put('/v1/subscription/invalid-id')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field', path: 'id',
          }),
        ]),
      });
    });

    test('should fail if subscription not found', async () => {
      const res = await request(app)
        .put(`/v1/subscription/${v4()}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field', path: 'id',
          }),
        ]),
      });
    });

    test('should update subscription', async () => {
      const active = await seedSubscribe();
      const res = await request(app)
        .put(`/v1/subscription/${active.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .field('name', 'Paket Premium')
        .field('price', 100000)
        .field('duration_in_days', 30)
        .field('code_duration', '30 days')
        .field('summary', 'Paket Premium')
        .field('description', 'Paket Premium');

      expectStandardResponse(res, {
        status: 200,
        message: 'Subscribe updated successfully',
        data: expect.objectContaining({
          id: expect.any(String),
          name: expect.any(String),
          price: expect.any(Number),
          duration_in_days: expect.any(Number),
          code_duration: expect.any(String),
          summary: expect.any(String),
          description: expect.any(String),
          image_path: expect.any(String),
        }),
        errors: [],
      });
      await active.reload();
      expect(active.name).toBe('Paket Premium');
      expect(active.price).toBe(100000);
    });
  });
});
