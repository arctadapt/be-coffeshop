function assertTestDatabase(env = process.env) {
  if (env.NODE_ENV !== 'test' || env.ALLOW_TEST_DATABASE_RESET !== 'yes' || !env.DB_NAME_TEST || !/^[a-z0-9_]+_test$/i.test(env.DB_NAME_TEST) || env.DB_NAME_TEST === env.DB_NAME || !['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST)) {
    throw new Error('Integration tests require an explicitly approved local database ending in _test, distinct from DB_NAME.');
  }
}
module.exports = { assertTestDatabase };
