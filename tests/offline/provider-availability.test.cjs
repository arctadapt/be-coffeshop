const test = require('node:test');
const assert = require('node:assert/strict');
const { validateEnv } = require('../../utils/validateEnv');
const { requireIntegration, assertIntegrationEnabled } = require('../../utils/integrationAvailability');
const { createTransaction, isValidSignature } = require('../../utils/midtrans');
const { sendResetPasswordEmail } = require('../../utils/sendResetPasswordEmail');
const base = { NODE_ENV:'production', DB_USER:'fixture', DB_PASS:'fixture', DB_HOST:'db.example', DB_PORT:'5432', DB_NAME:'coffee', JWT_SECRET:'a'.repeat(32), JWT_REFRESH_SECRET:'b'.repeat(32), PUBLIC_API_ORIGIN:'https://coffee.example', MAIL_ENABLED:'false', MIDTRANS_ENABLED:'false' };
test('explicit provider disable permits catalog-only hosting and preserves default credential requirements', () => {
  assert.equal(validateEnv(base), true);
  assert.throws(() => validateEnv({ ...base, MAIL_ENABLED:'true' }), /MAIL_FROM_ADDRESS/);
  assert.throws(() => validateEnv({ ...base, MIDTRANS_ENABLED:'true' }), /MIDTRANS_SERVER_KEY/);
  assert.throws(() => validateEnv({ ...base, MAIL_ENABLED:'off' }), /MAIL_ENABLED/);
});
test('disabled providers do not call network or transport', async () => {
  const never = async () => assert.fail('Provider contacted');
  await assert.rejects(createTransaction({}, { env:base, fetcher:never }), { status:503 });
  await assert.rejects(sendResetPasswordEmail('demo@example.com','123456','https://coffee.example/reset',{ env:base, fetcher:never, transportFactory:never }), { status:503 });
  assert.equal(isValidSignature({}, base), false);
  assert.throws(() => assertIntegrationEnabled('mail', base), { status:503 });
});
test('route guard denies disabled operations before controller', () => {
  const previous = process.env.MAIL_ENABLED;
  try { process.env.MAIL_ENABLED='false'; requireIntegration('mail')({}, {}, error => assert.equal(error.status,503)); }
  finally { if (previous === undefined) delete process.env.MAIL_ENABLED; else process.env.MAIL_ENABLED=previous; }
});
