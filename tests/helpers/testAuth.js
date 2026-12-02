const request = require('supertest');
const { expectStandardResponse } = require('./ExpectStandarResponse');

let self = {};

self.testAuth = ({ app, method, endpoint, userToken }) => {
  test('should fail without token', async () => {
    const res = await request(app)[method](endpoint);
    expectStandardResponse(res, {
      status: 401,
      message: 'Authentication required or session expired',
      data: [],
      errors: [],
    });
  });

  test('should fail if token is invalid', async () => {
    const res = await request(app)
      [method](endpoint)
      .set('Authorization', 'Bearer invalid-token');

    expectStandardResponse(res, {
      status: 401,
      message: 'Authentication required or session expired',
      data: [],
      errors: [],
    });
  });

  test('should fail if not authorized role', async () => {
    const token = typeof userToken === 'function' ? userToken() : userToken;
    const res = await request(app)
      [method](endpoint)
      .set('Authorization', `Bearer ${token}`);

    expectStandardResponse(res, {
      status: 403,
      message: 'Access denied',
      data: [],
      errors: [],
    });
  });
};

module.exports = self;
