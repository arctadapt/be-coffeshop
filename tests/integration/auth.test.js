const request = require('supertest');
const app = require('../../app');
const path = require('path');
const {
  seedSubscribe,
  seedMerchant,
  seedShift,
  deleteTableRecord,
  seedUserWithRole,
  createUserResetPassword,
} = require('../helpers/database');
const { generateAccessToken, generateRefreshToken } = require('../helpers/jwt');
const { expectStandardResponse } = require('../helpers/ExpectStandarResponse');
const { v4 } = require('uuid');

describe('AUTH API', () => {
  let newSubscribe,
    newMerchant,
    newShift,
    adminUser,
    InvalidUserSubscribe,
    InvalidUserSchedule,
    adminAccessToken;

  beforeAll(async () => {
    newSubscribe = await seedSubscribe();
    newMerchant = await seedMerchant();
    newShift = await seedShift({
      merchant: newMerchant,
      isToday: false,
    });
    adminUser = await seedUserWithRole({ rolename: 'Super Admin' });
    InvalidUserSubscribe = await seedUserWithRole({
      rolename: 'Owner',
      merchant: newMerchant,
      subscribe: newSubscribe,
      isExpired: true,
    });
    InvalidUserSchedule = await seedUserWithRole({
      rolename: 'Store Staff',
      merchant: newMerchant,
      subscribe: newSubscribe,
      shift: newShift,
      isExpired: false,
    });
    adminAccessToken = await generateAccessToken(adminUser.result);
  });

  afterAll(async () => {
    await deleteTableRecord(['user', 'subscribe', 'master_shift', 'merchant']);
  });

  // Register
  describe('POST /auth/register', () => {
    test('should fail if field is empty', async () => {
      const res = await request(app)
        .post('/v1/auth/register')
        .set('Content-Type', 'multipart/form-data')
        .field('firstName', '');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'Invalid value',
            path: 'firstName',
            location: 'body',
          }),
        ]),
      });
    });

    test('should fail if fields is duplicated', async () => {
      const res = await request(app)
        .post('/v1/auth/register')
        .set('Content-Type', 'multipart/form-data')
        .field('userName', adminUser.payload.userName);

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'Username has been registerd, please use another username!',
            path: 'userName',
            location: 'body',
          }),
        ]),
      });
    });

    test('should fail if image is invalid file type', async () => {
      const res = await request(app)
        .post('/v1/auth/register')
        .set('Content-Type', 'multipart/form-data')
        .attach('logo', path.resolve(__dirname, '../files/dummy.txt'));

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'File type must be jpeg, png, or webp',
            path: 'logo',
            location: 'body',
          }),
        ]),
      });
    });

    test('should fail if subscribe is not found', async () => {
      const res = await request(app)
        .post('/v1/auth/register')
        .set('Content-Type', 'multipart/form-data')
        .field('subscribe_id', v4());

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'Subscribe not found!',
            path: 'subscribe_id',
            location: 'body',
          }),
        ]),
      });
    });

    test('should create new user owner', async () => {
      const res = await request(app)
        .post('/v1/auth/register')
        .set('Content-Type', 'multipart/form-data')
        .field('firstName', 'test')
        .field('lastName', 'test')
        .field('email', 'test@example.com')
        .field('userName', 'testaccount')
        .field('password', 'password')
        .field('passwordConfirmation', 'password')
        .field('merchant_name', 'merchant test')
        .field('address', 'indonesia')
        .field('phone', '123456789')
        .field('subscribe_id', newSubscribe.id)
        .attach('logo', path.resolve(__dirname, '../files/dummy.png'));

      expectStandardResponse(res, {
        status: 201,
        message: 'User & Merchant registered successfully',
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

  // Login
  describe('POST /auth/login', () => {
    test('should fail if field is empty', async () => {
      const res = await request(app)
        .post('/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send({ userName: '' });

      expect(res.statusCode).toBe(422);
      expect(res.body.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: `Username is required`,
            path: 'userName',
            location: 'body',
          }),
        ])
      );
    });

    test('should fail if user is not found', async () => {
      const res = await request(app)
        .post('/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send({ userName: 'test' });

      expect(res.statusCode).toBe(422);
      expect(res.body.errors).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'Invalid username.',
            path: 'userName',
            location: 'body',
          }),
        ])
      );
    });

    test('should fail if user subscribe is expired', async () => {
      const res = await request(app)
        .post('/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send({
          userName: InvalidUserSubscribe.payload.userName,
          password: InvalidUserSubscribe.payload.password,
        });

      expectStandardResponse(res, {
        status: 403,
        message: 'Subscribe is expired, please renew your subscription',
        data: expect.objectContaining({
          snapToken: expect.any(String),
          redirectUrl: expect.any(String),
        }),
        errors: [],
      });
    });

    test('should fail if user with role ( Store Staff ) is login not same as schedule', async () => {
      const res = await request(app)
        .post('/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send({
          userName: InvalidUserSchedule.payload.userName,
          password: InvalidUserSchedule.payload.password,
        });

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            value: 'storestaff',
            msg: 'You are not allowed to login out of your shift schedules!',
            path: 'userName',
            location: 'body',
          }),
        ]),
      });
    });

    test('should login user', async () => {
      const res = await request(app)
        .post('/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send({
          userName: adminUser.payload.userName,
          password: adminUser.payload.password,
        });

      expectStandardResponse(res, {
        status: 200,
        message: 'Login successfully',
        data: expect.objectContaining({
          token: expect.any(String),
        }),
        errors: [],
      });
    });
  });

  // Refresh Token
  describe('POST /auth/refresh', () => {
    test('should fail if field is empty', async () => {
      const res = await request(app)
        .post('/v1/auth/refresh')
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 401,
        message: 'Access denied!',
        data: [],
        errors: [],
      });
    });

    test('should fail if refresh token is not found', async () => {
      const res = await request(app)
        .post('/v1/auth/refresh')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .set('Cookie', '')
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 401,
        message: 'Access denied!',
        data: [],
        errors: [],
      });
    });

    test('should refresh token', async () => {
      const refreshToken = await generateRefreshToken(adminUser.result);
      const res = await request(app)
        .post('/v1/auth/refresh')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .set('Cookie', `refreshToken=${refreshToken}`)
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 200,
        message: 'Token refreshed successfully',
        data: expect.objectContaining({
          token: expect.any(String),
        }),
        errors: [],
      });
    });
  });

  // Profile
  describe('GET /auth/me', () => {
    test('should get user data', async () => {
      const res = await request(app)
        .get('/v1/auth/me')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 200,
        message: 'Successfully get profile data!',
        data: expect.objectContaining({
          id: expect.any(String),
          userName: expect.any(String),
          email: expect.any(String),
          firstName: expect.any(String),
          lastName: expect.any(String),
          role: expect.any(String),
        }),
        errors: [],
      });
    });
  });

  // Logout
  describe('POST /auth/logout', () => {
    test('should logout user', async () => {
      const res = await request(app)
        .delete('/v1/auth/logout')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 200,
        message: 'Logout Successfully!',
        data: [],
        errors: [],
      });
    });
  });

  // Forgot Password
  describe('POST /auth/forgot-password', () => {
    test('should fail if field is empty', async () => {
      const res = await request(app)
        .post('/v1/auth/forgot-password')
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'Email is required',
            path: 'email',
            location: 'body',
          }),
        ]),
      });
    });

    test('should fail if email is invalid', async () => {
      const res = await request(app)
        .post('/v1/auth/forgot-password')
        .set('Content-Type', 'application/json')
        .send({ email: 'test' });

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'Invalid email address',
            path: 'email',
            location: 'body',
          }),
        ]),
      });
    });

    test('should fail if email is not found', async () => {
      const res = await request(app)
        .post('/v1/auth/forgot-password')
        .set('Content-Type', 'application/json')
        .send({ email: 'Kb5w0@example.com' });

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'Email not found!',
            path: 'email',
            location: 'body',
          }),
        ]),
      });
    });

    test('should success send otp forgot password', async () => {
      const res = await request(app)
        .post('/v1/auth/forgot-password')
        .set('Content-Type', 'application/json')
        .send({ email: adminUser.payload.email });

      expectStandardResponse(res, {
        status: 200,
        message: 'OTP successfully sent to your email',
        data: [],
        errors: [],
      });
    }, 10000);
  });

  // Validate token
  describe('GET /auth/validate-token/:token', () => {
    let validUserResetPass;

    beforeAll(async () => {
      validUserResetPass = await createUserResetPassword({
        user: adminUser.result,
        isExpired: false,
      });
    });

    afterAll(async () => {
      await deleteTableRecord(['user_reset_password']);
    });

    test('should fail if token is invalid', async () => {
      const res = await request(app)
        .get('/v1/auth/validate-token/invalid-token')
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 404,
        message: 'Token is invalid or has expired',
        data: [],
        errors: [],
      });
    });

    test('should success validate token', async () => {
      const res = await request(app)
        .get(`/v1/auth/validate-token/${validUserResetPass.reset_token}`)
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 200,
        message: 'Token is valid',
        data: [],
        errors: [],
      });
    });
  });

  // Check token
  describe('POST /auth/check-token-pin/:token', () => {
    let userResetPass;

    afterEach(async () => {
      await deleteTableRecord(['user_password_reset']);
    });

    test('should fail if token is invalid', async () => {
      const res = await request(app)
        .post('/v1/auth/check-token-pin/invalid-token')
        .set('Content-Type', 'application/json')
        .send({ otp: '123456' });

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            value: 'invalid-token',
            msg: 'Verification failed!',
            path: 'token',
            location: 'params',
          }),
        ]),
      });
    });

    test('should fail if token is expired', async () => {
      userResetPass = await createUserResetPassword({
        user: adminUser.result,
        isExpired: true,
      });

      const res = await request(app)
        .post(`/v1/auth/check-token-pin/${userResetPass.reset_token}`)
        .set('Content-Type', 'application/json')
        .send({ otp: userResetPass.otp });

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            value: userResetPass.reset_token,
            msg: 'Token was not found or has expired',
            path: 'token',
            location: 'params',
          }),
        ]),
      });
    });

    test('should success check token', async () => {
      userResetPass = await createUserResetPassword({
        user: adminUser.result,
        isExpired: false,
      });

      const res = await request(app)
        .post(`/v1/auth/check-token-pin/${userResetPass.reset_token}`)
        .set('Content-Type', 'application/json')
        .send({ otp: userResetPass.otp });

      expectStandardResponse(res, {
        status: 200,
        message: 'OTP valid',
        data: [],
        errors: [],
      });
    });
  });

  // Reset Password
  describe('/reset-password/:token', () => {
    let userResetPass;

    afterEach(async () => {
      await deleteTableRecord(['user_password_reset']);
    });

    test('should fail if token is invalid', async () => {
      const res = await request(app)
        .post('/v1/auth/reset-password/invalid-token')
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            value: 'invalid-token',
            msg: 'Verification failed!',
            path: 'token',
            location: 'params',
          }),
        ]),
      });
    });

    test('should fail if token is expired', async () => {
      userResetPass = await createUserResetPassword({
        user: adminUser.result,
        isExpired: true,
      });

      const res = await request(app)
        .post(`/v1/auth/reset-password/${userResetPass.reset_token}`)
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            value: userResetPass.reset_token,
            msg: 'Token was not found or has expired',
            path: 'token',
            location: 'params',
          }),
        ]),
      });
    });

    test('should fail if password confirmation does not match', async () => {
      userResetPass = await createUserResetPassword({
        user: adminUser.result,
        isExpired: false,
      });

      const res = await request(app)
        .post(`/v1/auth/reset-password/${userResetPass.reset_token}`)
        .set('Content-Type', 'application/json')
        .send({
          otp: userResetPass.otp,
          newPassword: '12345678',
          passwordConfirmation: '123456789',
        });

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            type: 'field',
            msg: 'Password confirmation does not match password',
            path: 'passwordConfirmation',
            location: 'body',
          }),
        ]),
      });
    });

    test('should success reset password', async () => {
      userResetPass = await createUserResetPassword({
        user: adminUser.result,
        isExpired: false,
      });

      const res = await request(app)
        .post(`/v1/auth/reset-password/${userResetPass.reset_token}`)
        .set('Content-Type', 'application/json')
        .send({
          otp: userResetPass.otp,
          newPassword: '12345678',
          passwordConfirmation: '12345678',
        });

      expectStandardResponse(res, {
        status: 200,
        message: 'Password updated successfully',
        data: [],
        errors: [],
      });
    });
  });
});
