const request = require('supertest');
const app = require('../../app');
const { expectStandardResponse } = require('../helpers/ExpectStandarResponse');
const {
  seedUserWithRole,
  seedMerchant,
  seedCategory,
  deleteTableRecord,
} = require('../helpers/database');
const { generateAccessToken } = require('../helpers/jwt');
const { testAuth } = require('../helpers/testAuth');
const { v4 } = require('uuid');
const path = require('path');

describe('CATEGORY API', () => {
  let adminUser, adminToken, newMerchant, ownerUser, ownerToken, categoryData;

  beforeAll(async () => {
    adminUser = await seedUserWithRole({ rolename: 'Super Admin' });
    adminToken = await generateAccessToken(adminUser.result);
    newMerchant = await seedMerchant();
    ownerUser = await seedUserWithRole({
      rolename: 'Owner',
      merchant: newMerchant,
    });
    ownerToken = await generateAccessToken(ownerUser.result);
    categoryData = await seedCategory({ merchant: newMerchant });
  });

  afterAll(async () => {
    await deleteTableRecord(['user', 'merchant', 'category']);
  });

  describe('POST /category', () => {
    testAuth({
      app,
      method: 'post',
      endpoint: '/v1/category',
      userToken: () => adminToken,
    });

    test('should fail if field is empty', async () => {
      const res = await request(app)
        .post('/v1/category')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('merchant_id', '')
        .field('name', '')
        .attach('image', '');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'name is required',
            path: 'name',
            location: 'body',
          }),
        ]),
      });
    });

    test('should fail if merchant not found', async () => {
      const res = await request(app)
        .post('/v1/category')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('merchant_id', v4())
        .field('name', 'Coba Category')
        .attach('image', '');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'Merchant not found',
            path: 'merchant_id',
            location: 'body',
          }),
        ]),
      });
    });

    test('should failed if duplicate name', async () => {
      const res = await request(app)
        .post('/v1/category')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('merchant_id', newMerchant.id)
        .field('name', categoryData.name)
        .attach('image', '');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'category name have used on this merchant!',
            path: 'name',
            location: 'body',
          }),
        ]),
      });
    });

    test('should fail if image is invalid file type', async () => {
      const res = await request(app)
        .post('/v1/category')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('merchant_id', newMerchant.id)
        .field('name', 'Coba Category')
        .attach('photo', path.resolve(__dirname, '../files/dummy.txt'));

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'File type must be jpeg, png, or webp',
            path: 'photo',
            location: 'body',
          }),
        ]),
      });
    });
  });

  describe('GET /category', () => {
    test('should fail if x-merchant-id header is empty', async () => {
      const res = await request(app).get('/v1/category');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            location: 'headers',
            msg: 'Merchant ID is required',
            path: 'x-merchant-id',
            type: 'field',
          }),
        ]),
      });
    });

    test('should fail if merchant not found', async () => {
      const UUID = v4();

      const res = await request(app)
        .get('/v1/category')
        .set('x-merchant-id', UUID);

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            location: 'headers',
            msg: 'Merchant not found!',
            path: 'x-merchant-id',
            type: 'field',
            value: UUID,
          }),
        ]),
      });
    });

    test('should success', async () => {
      const res = await request(app)
        .get('/v1/category')
        .set('x-merchant-id', newMerchant.id);

      expectStandardResponse(res, {
        status: 200,
        message: 'Categories fetched successfully',
        data: expect.arrayContaining([
          expect.objectContaining({
            id: expect.any(String),
            image_path: expect.any(String),
            merchant_id: expect.any(String),
            name: expect.any(String),
            unique_id: expect.any(String),
          }),
        ]),
        errors: [],
      });
    });
  });

  describe('PUT /category/:id', () => {
    testAuth({
      app,
      method: 'put',
      endpoint: '/v1/category/:id',
      userToken: () => adminToken,
    });

    test('should fail if field is empty', async () => {
      const res = await request(app)
        .put('/v1/category/:id')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('merchant_id', '')
        .field('name', '')
        .attach('image', '');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Merchant ID is required',
          }),
        ]),
      });
    });

    test('should fail if merchant not found', async () => {
      const res = await request(app)
        .put('/v1/category/:id')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('merchant_id', v4())
        .field('name', 'Coba Category')
        .attach('image', '');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Merchant not found',
          }),
        ]),
      });
    });

    test('should fail if duplicate name', async () => {
      const res = await request(app)
        .put('/v1/category/:id')
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('merchant_id', newMerchant.id)
        .field('name', categoryData.name)
        .attach('image', '')
        .field('id', v4());

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Category name have used on this merchant',
          }),
        ]),
      });
    });
  });

  describe('DELETE /category/:id', () => {
    testAuth({
      app,
      method: 'delete',
      endpoint: '/v1/category/:id',
      userToken: () => adminToken,
    });

    test('should fail if params id is invalid', async () => {
      const res = await request(app)
      .delete('/v1/category/invalid-id')
      .set('Authorization', `Bearer ${ownerToken}`);
      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Category ID must be a valid UUID',
          }),
        ]),
      });
    });

    test('should fail if category not found', async () => {
      const res = await request(app)
        .delete(`/v1/category/${v4()}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Category not found',
          }),
        ]),
      });
    });

    test('should success', async () => {
      const res = await request(app)
        .delete(`/v1/category/${categoryData.id}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expectStandardResponse(res, {
        status: 200,
        message: 'Category deleted successfully',
        data: expect.objectContaining({
          id: expect.any(String),
          image_path: expect.any(String),
          merchant_id: expect.any(String),
          name: expect.any(String),
          unique_id: expect.any(String),
        }),
        errors: [],
      });
    });
  });
});
