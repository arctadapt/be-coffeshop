const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const rules = require('../../utils/subscriptionRules');
const midtrans = require('../../utils/midtrans');
const { sendResetPasswordEmail, message } = require('../../utils/sendResetPasswordEmail');
const { validateEnv } = require('../../utils/validateEnv');
const Module = require('node:module');
const env = { MIDTRANS_SERVER_KEY: 'offline-test-key', MIDTRANS_ENV: 'sandbox' };
const now = new Date('2026-12-01T00:00:00Z');
const plan = { id: 'plan', price: 150000, duration_in_days: 30, merchant_limit: 3 };
const attempt = { ...rules.planSnapshot(plan), order_id: 'SUB-demo', status: 'pending' };
const current = { subscribe_id: 'plan', start_date: '2026-11-01', end_date: '2027-01-01', transaction_status: 'settlement' };
const remote = { order_id: attempt.order_id, gross_amount: '150000.00', currency: 'IDR', transaction_status: 'settlement' };
function signed(payload) { return { ...payload, signature_key: createHash('sha512').update(`${payload.order_id}${payload.status_code}${payload.gross_amount}${env.MIDTRANS_SERVER_KEY}`).digest('hex') }; }
test('signature validates authentic body and rejects missing key and modified amount', () => {
  const body = signed({ ...remote, status_code: '200' });
  assert.equal(midtrans.isValidSignature(body, env), true);
  assert.equal(midtrans.isValidSignature(body, {}), false);
  assert.equal(midtrans.isValidSignature({ ...body, gross_amount: '1.00' }, env), false);
  assert.equal(midtrans.isValidSignature({ ...body, signature_key: 'invalid' }, env), false);
});
test('malformed callback order id rejected', () => assert.equal(midtrans.isValidSignature(signed({ ...remote, order_id: '../status', status_code: '200' }), env), false));
test('Snap checkout uses sandbox URL and server price', async () => {
  const result = await midtrans.createTransaction({ transaction_details: { order_id: attempt.order_id, gross_amount: attempt.gross_amount } }, { env, fetcher: async (url, options) => {
    assert.equal(url, 'https://app.sandbox.midtrans.com/snap/v1/transactions');
    assert.equal(options.method, 'POST');
    assert.equal(JSON.parse(options.body).transaction_details.gross_amount, 150000);
    assert.equal(options.redirect, 'error');
    return { ok: true, json: async () => ({ token: 'test-token', redirect_url: 'https://app.sandbox.midtrans.com/snap/v2/vtweb/test' }) };
  } });
  assert.equal(result.token, 'test-token');
});
test('foreign redirect rejected', async () => {
  await assert.rejects(midtrans.createTransaction({}, { env, fetcher: async () => ({ ok: true, json: async () => ({ token: 'test', redirect_url: 'https://example.org' }) }) }), { status: 503 });
});
test('gateway errors do not leak response or secret', async () => {
  await assert.rejects(midtrans.getTransactionStatus('SUB-demo', { env, fetcher: async () => { throw new Error('private upstream payload'); } }), { message: 'Payment gateway unavailable', status: 503 });
});
test('status fetched from fixed provider URL', async () => {
  assert.deepEqual(await midtrans.getTransactionStatus('SUB-demo', { env, fetcher: async url => { assert.equal(url, 'https://api.sandbox.midtrans.com/v2/SUB-demo/status'); return { ok: true, json: async () => remote }; } }), remote);
});
test('price, amount and plan values validated as positive integer rupiah', () => {
  for (const value of [-1, 0, 2.5, '1e6']) assert.throws(() => rules.planSnapshot({ ...plan, price: value }));
  assert.equal(rules.amount('150000.00'), 150000);
  assert.throws(() => rules.amount('150000.01'));
});
test('provider amount, currency and order must match stored attempt', () => {
  for (const change of [{ gross_amount: '1.00' }, { currency: 'USD' }, { order_id: 'foreign' }]) assert.throws(() => rules.verifiedState(attempt, { ...remote, ...change }));
});
test('payment status and fraud state evaluated from verified response', () => {
  assert.equal(rules.verifiedState(attempt, remote), 'settlement');
  assert.equal(rules.verifiedState(attempt, { ...remote, transaction_status: 'capture', fraud_status: 'challenge' }), 'pending');
  assert.equal(rules.verifiedState(attempt, { ...remote, transaction_status: 'capture', fraud_status: 'accept' }), 'capture');
  assert.equal(rules.verifiedState(attempt, { ...remote, transaction_status: 'refund' }), 'review');
  assert.throws(() => rules.verifiedState(attempt, { ...remote, transaction_status: 'invented' }));
});
test('same plan renewal extends existing paid end date once', () => {
  const next = rules.nextEntitlement(current, attempt, now);
  assert.equal(next.start_date.toISOString(), '2026-11-01T00:00:00.000Z');
  assert.equal(next.end_date.toISOString(), '2027-01-31T00:00:00.000Z');
  assert.equal(next.merchant_limit_snapshot, 3);
  assert.equal(rules.paymentDecision({ ...attempt, applied_at: now }, 'settlement'), 'ignore');
});
test('trial conversion uses paid plan duration and does not carry trial balance', () => {
  const next = rules.nextEntitlement({ ...current, transaction_status: 'trial', subscribe_id: 'trial' }, attempt, now);
  assert.equal(next.end_date.toISOString(), '2026-12-31T00:00:00.000Z');
  assert.equal(next.start_date, now);
});
test('active paid plan switch is blocked until expiry', () => {
  assert.throws(() => rules.assertPlanChange(current, { ...attempt, subscribe_id: 'different' }, now), { status: 409 });
  assert.doesNotThrow(() => rules.assertPlanChange({ ...current, end_date: '2026-11-30' }, { ...attempt, subscribe_id: 'different' }, now));
});
test('out-of-order terminal success and refunds require review, never auto extend', () => {
  assert.equal(rules.paymentDecision({ ...attempt, status: 'expire' }, 'settlement'), 'review');
  assert.equal(rules.paymentDecision({ ...attempt, applied_at: now }, 'pending'), 'ignore');
  assert.equal(rules.paymentDecision({ ...attempt, applied_at: now }, 'review'), 'review');
});
test('reset email escapes markup and rejects unsafe link or malformed OTP', () => {
  const mail = message('demo@example.com', '123456', 'https://example.com/reset?a=1&b=2', { MAIL_FROM_ADDRESS: 'sender@example.com' });
  assert.ok(mail.html.includes('&amp;'));
  assert.throws(() => message('demo@example.com', '123456', 'javascript:alert(1)'));
  assert.throws(() => message('demo@example.com', '<img>', 'https://example.com'));
});
test('Resend mode uses HTTPS with stubbed fetch and generic failure', async () => {
  const cfg = { MAIL_MAILER: 'resend', RESEND_API_KEY: 'test', MAIL_FROM_ADDRESS: 'sender@example.com' };
  await sendResetPasswordEmail('demo@example.com','123456','https://example.com/reset', { env: cfg, fetcher: async (url, opts) => { assert.equal(url, 'https://api.resend.com/emails'); assert.deepEqual(JSON.parse(opts.body).to, ['demo@example.com']); return { ok: true }; } });
  await assert.rejects(sendResetPasswordEmail('demo@example.com','123456','https://example.com/reset', { env: cfg, fetcher: async () => ({ ok: false }) }), { message: 'Email delivery failed' });
});
test('SMTP requires trusted TLS and uses bounded timeout', async () => {
  await sendResetPasswordEmail('demo@example.com','123456','https://example.com/reset', { env: { MAIL_HOST:'localhost', MAIL_PORT:'587', MAIL_FROM_ADDRESS:'sender@example.com' }, transportFactory: opts => { assert.equal(opts.requireTLS, true); assert.equal(opts.tls.rejectUnauthorized, true); assert.equal(opts.connectionTimeout, 10000); return { sendMail: async mail => assert.equal(mail.to,'demo@example.com') }; } });
});
test('production Resend configuration does not require SMTP credentials', () => {
  const cfg = { NODE_ENV:'production', DB_USER:'u', DB_PASS:'p', DB_NAME:'db', DB_HOST:'localhost', DB_PORT:'5432', JWT_SECRET:'a'.repeat(32), JWT_REFRESH_SECRET:'b'.repeat(32), MAIL_MAILER:'resend', MAIL_FROM_ADDRESS:'sender@example.com', MAIL_FROM_NAME:'Coffee', RESEND_API_KEY:'test', MIDTRANS_SERVER_KEY:'test', MIDTRANS_CLIENT_KEY:'test', RESET_PASSWORD_URL:'https://example.com/reset', PUBLIC_API_ORIGIN:'https://example.com' };
  assert.equal(validateEnv(cfg), true);
  assert.throws(() => validateEnv({ ...cfg, RESEND_API_KEY:'' }));
});
function fixture({ gatewayFails = false } = {}) {
  const tx = { LOCK: { UPDATE:'UPDATE' } };
  const rows = [];
  const subscription = { id:'sub', ...current, async update(values, options) { assert.equal(options.transaction,tx); Object.assign(this, values); } };
  const account = { id:'owner', firstName:'Demo', email:'demo@example.com', getRoles: async () => [{ role_name:'Owner' }] };
  const Op = { in: Symbol('in') };
  const link = { user_id:'owner', subscribe_exist_id:'sub' };
  let calls = 0;
  const models = { user:{ findOne: async () => account }, subscribe:{ findOne: async () => plan }, subscribe_exist:{ findByPk: async () => subscription }, user_subscribe_exist:{ findAll:async () => [link], findOne:async ({where}) => where.user_id === 'owner' ? link : null }, change_subscribe:{findOne:async()=>null}, subscription_payment:{findAll:async ({where})=>rows.filter(row=>where.status[Op.in].includes(row.status)), findOne:async ({where})=>rows.find(row=>row.order_id===where.order_id), findByPk:async id=>rows.find(row=>row.id===id), create:async (values)=>{ const row={...values,id:'row',async update(fields,options){assert.equal(options.transaction,tx);Object.assign(this,fields);}};rows.push(row);return row; }} };
  const mocks = { '../models':models, sequelize:{Op}, './db':{dbTransaction: async fn=>fn(tx)}, './midtrans':{createTransaction:async()=>{calls++;if(gatewayFails)throw Object.assign(new Error('Unavailable'),{status:503});return {token:'test',redirect_url:'https://app.sandbox.midtrans.com/snap/v2/vtweb/test'};},getTransactionStatus:async order_id=>({...remote,order_id})} };
  const original=Module._load;const path=require.resolve('../../utils/subscriptionPayment');delete require.cache[path];Module._load=function(request,parent,...args){return Object.hasOwn(mocks,request)?mocks[request]:original.call(this,request,parent,...args);};let service;try{service=require(path);}finally{Module._load=original;}
  return {service,subscription,account,rows,getCalls:()=>calls};
}
test('checkout preserves active entitlement and reuses an open attempt; callback replay does not extend twice', async () => {
  const f=fixture();const before=f.subscription.end_date;const a=await f.service.createCheckout(f.account,'plan');const b=await f.service.createCheckout(f.account,'plan');assert.equal(a.orderId,b.orderId);assert.equal(f.getCalls(),1);assert.equal(f.subscription.end_date,before);
  await f.service.processNotification(a.orderId);const after=f.subscription.end_date.toISOString();await f.service.processNotification(a.orderId);assert.equal(f.subscription.end_date.toISOString(),after);assert.equal(f.rows[0].status,'settlement');
});
test('ambiguous gateway failure reserves order and blocks duplicate purchase', async () => {
  const f=fixture({gatewayFails:true});await assert.rejects(f.service.createCheckout(f.account,'plan'),{status:503});assert.equal(f.rows[0].status,'unknown');await assert.rejects(f.service.createCheckout(f.account,'plan'),{status:409});assert.equal(f.getCalls(),1);
});
test('owner cannot reconcile another owner payment', async () => {
  const f=fixture();const a=await f.service.createCheckout(f.account,'plan');await assert.rejects(f.service.reconcileCheckout({id:'foreign'},a.orderId),{status:404});
});
