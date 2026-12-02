require('../setup/guard').assertTestDatabase();
jest.mock('../../utils/sendResetPasswordEmail',()=>({sendResetPasswordEmail:jest.fn().mockResolvedValue(undefined)}));
const {sendResetPasswordEmail}=require('../../utils/sendResetPasswordEmail');
const db=require('../../models');
const bcrypt=require('bcryptjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
const request = require('supertest');
const app = require('../../app');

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

  beforeEach(async()=>{await db.sequelize.query('TRUNCATE TABLE request_rate_limits');sendResetPasswordEmail.mockClear();});
  const originalResetUrl=process.env.RESET_PASSWORD_URL;
  beforeAll(async () => {
    process.env.RESET_PASSWORD_URL='https://example.invalid/reset';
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
    if(originalResetUrl===undefined)delete process.env.RESET_PASSWORD_URL;else process.env.RESET_PASSWORD_URL=originalResetUrl;
    await db.sequelize.close();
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
            msg: 'Invalid field',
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
            msg: 'Invalid field',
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
        .attach('logo', Buffer.from('invalid image'), 'bad.png');

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field',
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
            msg: 'Invalid field',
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
        .attach('logo', png, 'fixture.png');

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
            msg: 'Invalid field',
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
            msg: 'Invalid field',
            path: 'userName',
            location: 'body',
          }),
        ])
      );
    });

    test('expired owner can authenticate for renewal but has no tenant access', async () => {
      const res = await request(app)
        .post('/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send({
          userName: InvalidUserSubscribe.payload.userName,
          password: InvalidUserSubscribe.payload.password,
        });
      expect(res.status).toBe(200);
      const token=res.body.data.token;
      const profile=await request(app).get('/v1/auth/me').set('Authorization','Bearer '+token);
      expect(profile.status).toBe(200);
      expect(profile.body.data.merchant).toEqual([]);
      expect((await request(app).get('/v1/category').set('Authorization','Bearer '+token).set('x-merchant-id',newMerchant.id)).status).toBe(403);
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
            msg: 'Invalid field',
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

  test('repeated recovery requests are rate limited', async()=>{
    const email='missing@example.invalid';
    for(let i=0;i<5;i++)expect((await request(app).post('/v1/auth/forgot-password').send({email})).status).toBe(200);
    const blocked=await request(app).post('/v1/auth/forgot-password').send({email});
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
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
        message: 'Authentication required or session expired',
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
        message: 'Authentication required or session expired',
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
            msg: 'Invalid field',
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
            msg: 'Invalid field',
            path: 'email',
            location: 'body',
          }),
        ]),
      });
    });

    test('unknown email gets generic success without delivery', async () => {
      const res = await request(app)
        .post('/v1/auth/forgot-password')
        .set('Content-Type', 'application/json')
        .send({ email: 'Kb5w0@example.com' });
      expect(res.status).toBe(200);
      expect(res.body.message).toBe('If the account exists, a reset code will be sent');
      expect(sendResetPasswordEmail).not.toHaveBeenCalled();
    });

    test('should success send otp forgot password', async () => {
      const res = await request(app)
        .post('/v1/auth/forgot-password')
        .set('Content-Type', 'application/json')
        .send({ email: adminUser.payload.email });

      expectStandardResponse(res, {
        status: 200,
        message: 'If the account exists, a reset code will be sent',
        data: [],
        errors: [],
      });
      expect(sendResetPasswordEmail).toHaveBeenCalledTimes(1);
      const [email,otp,url]=sendResetPasswordEmail.mock.calls[0];
      expect(email).toBe(adminUser.payload.email);
      expect(otp).toMatch(/^\d{6}$/);
      expect(url).toMatch(/^https:\/\/example\.invalid\/reset\//);
      const stored=await db.user_password_reset.findOne({where:{user_id:adminUser.result.id}});
      expect(stored.otp).not.toBe(otp);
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
      await deleteTableRecord(['user_password_reset']);
    });

    test('should fail if token is invalid', async () => {
      const res = await request(app)
        .get('/v1/auth/validate-token/invalid-token')
        .set('Content-Type', 'application/json')
        .send({});

      expectStandardResponse(res, {
        status: 404,
        message: 'Resource not found',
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
            msg: 'Invalid field',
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
        .send({ otp: '123456' });

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field',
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
        .send({ otp: '123456' });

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
            msg: 'Invalid field',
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
            msg: 'Invalid field',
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
          otp: '123456',
          newPassword: '12345678',
          passwordConfirmation: '123456789',
        });

      expectStandardResponse(res, {
        status: 422,
        message: 'Validation error',
        data: [],
        errors: expect.arrayContaining([
          expect.objectContaining({
            msg: 'Invalid field',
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
          otp: '123456',
          newPassword: '12345678',
          passwordConfirmation: '12345678',
        });

      expectStandardResponse(res, {
        status: 200,
        message: 'Password updated successfully',
        data: [],
        errors: [],
      });
      await adminUser.result.reload();
      expect(await bcrypt.compare('12345678',adminUser.result.password)).toBe(true);
      expect(await db.user_password_reset.count({where:{user_id:adminUser.result.id}})).toBe(0);
    });
  });
});
