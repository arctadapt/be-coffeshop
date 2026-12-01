let self = {};

self.expectStandardResponse = (
  res,
  { status = 200, message = '', data = null, errors = null }
) => {
  expect(res.status).toBe(status);
  expect(res.body).toHaveProperty('status', status);
  expect(res.body).toHaveProperty('message', message);

  if (data !== null) {
    expect(res.body).toHaveProperty('data');
    expect(res.body.data).toEqual(data);
  }

  if (errors !== null) {
    expect(res.body).toHaveProperty('errors');
    expect(res.body.errors).toEqual(errors);
  }
};

module.exports = self;
