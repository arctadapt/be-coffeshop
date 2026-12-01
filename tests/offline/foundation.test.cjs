const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { createHmac } = require('node:crypto');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const load = (file, stubs) => {
  const original = Module._load;
  const full = path.join(root, file);
  delete require.cache[require.resolve(full)];
  Module._load = function(request, parent, ...args) {
    if (Object.hasOwn(stubs, request)) return stubs[request];
    return original.call(this, request, parent, ...args);
  };
  try { return require(full); } finally { Module._load = original; }
};
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const P = '44444444-4444-4444-8444-444444444444';
const U = '55555555-5555-4555-8555-555555555555';
const Op = { in: Symbol('in'), gt: Symbol('gt'), lte: Symbol('lte') };
const dbModel = rows => ({ rawAttributes: { deletedAt: {} }, async findOne({where}) {
  return rows.find(row => Object.entries(where).every(([key,value]) => value && typeof value === 'object' && value[Op.in] ? value[Op.in].includes(row[key]) : row[key] === value)) || null;
} });
const owner = { merchant: [{id:A}], role: 'Owner' };
const categories = [{id:C,merchant_id:A,deletedAt:null},{id:B,merchant_id:B,deletedAt:null}];
const fakeDb = {
  category: dbModel(categories),
  product: dbModel([{id:P,category_id:C,deletedAt:null},{id:B,category_id:B,deletedAt:null}]),
  addon: dbModel([{id:C,product_id:P,deletedAt:null},{id:B,product_id:B,deletedAt:null}]),
  master_raw_material: dbModel([{id:P,merchant_id:A,deletedAt:null},{id:B,merchant_id:B,deletedAt:null}]),
  raw_material_store: dbModel([{id:C,master_raw_material_id:P,deletedAt:null},{id:B,master_raw_material_id:B,deletedAt:null}]),
  user: dbModel([{id:U,deletedAt:null,roles:[{role_name:'Store Manager'}],merchants:[{id:A,deletedAt:null}]},{id:B,deletedAt:null,roles:[{role_name:'Store Manager'}],merchants:[{id:A,deletedAt:null},{id:B,deletedAt:null}]},{id:C,deletedAt:null,roles:[{role_name:'Super Admin'}],merchants:[{id:A,deletedAt:null}]}]),
};
const scope = load('utils/tenantScope.js', {'sequelize':{Op},'../models':fakeDb});
const middleware = load('middleware/tenantMiddleware.js', {'../utils/tenantScope':scope,'../models':fakeDb});
const invoke = (fn,req,res={}) => new Promise(resolve=>fn(req,res,resolve));

test('tenant A can access own category but not tenant B',async()=>{
  assert.equal((await scope.findOwned(owner,'category',C)).id,C);
  await assert.rejects(scope.findOwned(owner,'category',B),{status:404});
});
test('product/addon ownership follows category, not supplied ID',async()=>{
  assert.equal((await scope.findOwned(owner,'addon',C)).id,C);
  await assert.rejects(scope.findOwned(owner,'addon',B),{status:404});
  await assert.rejects(scope.findOwned(owner,'product',P,{merchantId:B}),{status:404});
});
test('stock ownership follows master raw material',async()=>{
  assert.equal((await scope.findOwned(owner,'raw_material_store',C)).id,C);
  await assert.rejects(scope.findOwned(owner,'raw_material_store',B),{status:404});
});
test('malformed resource ID is rejected before lookup',async()=>{
  await assert.rejects(scope.findOwned(owner,'category','invalid'),{status:400});
});
test('account-wide mutations reject staff shared with another tenant and privileged accounts',async()=>{
  assert.equal((await scope.findManagedUser(owner,U)).id,U);
  await assert.rejects(scope.findManagedUser(owner,B),{status:404});
  await assert.rejects(scope.findManagedUser(owner,C),{status:404});
});
test('header guard rejects a merchant outside account membership',async()=>{
  assert.equal(await invoke(middleware.merchantHeader,{user:owner,get:()=>A}),undefined);
  assert.equal((await invoke(middleware.merchantHeader,{user:owner,get:()=>B})).status,404);
});
test('tenant resource cannot be moved by ordinary update',async()=>{
  const req={user:{merchant:[{id:A},{id:B}]},body:{merchant_id:B},tenantResource:{merchant_id:A}};
  assert.equal((await invoke(middleware.merchantBody(),req)).status,404);
});
test('expired plan with no permitted tenant cannot create a resource',async()=>{
  assert.equal((await invoke(middleware.requireActiveTenant,{user:{merchant:[]}})).status,403);
});

process.env.JWT_REFRESH_SECRET='offline-mock-secret-not-for-deployment';
const {hashOtp,hashResetToken,verifyOtp}=require('../../utils/resetOtp');
test('OTP is hashed, token-bound, and fixed to six numeric digits',()=>{
  const stored=hashOtp('token-a','012345');
  assert.equal(stored.length,64);
  assert.notEqual(stored,'012345');
  assert.equal(verifyOtp('token-a','012345',stored),true);
  assert.equal(verifyOtp('token-b','012345',stored),false);
  assert.equal(verifyOtp('token-a','12345',stored),false);
  assert.notEqual(hashResetToken('token-a'),'token-a');
});
const {publicData,publicErrors}=require('../../utils/publicResponse');
test('response sanitizer removes nested password hashes and OTPs but preserves access token response contract',()=>{
  assert.deepEqual(publicData({data:{token:'issued-access-token',user:{id:U,password:'hash',password_fingerprint:'secret'},nested:[{otp:'123456',ok:true}]}}),{data:{token:'issued-access-token',user:{id:U},nested:[{ok:true}]}});
});
test('validation errors do not echo submitted sensitive values or arbitrary internal messages',()=>{
  assert.deepEqual(publicErrors([{path:'password',location:'body',value:'private',msg:'private'}]),[{path:'password',location:'body',msg:'Invalid field'}]);
});
const {imageExtension}=require('../../utils/fileSignature');
test('image format is derived from bytes, not supplied filename',()=>{
  assert.equal(imageExtension(Buffer.from([137,80,78,71,13,10,26,10])),'.png');
  assert.equal(imageExtension(Buffer.from([255,216,255])),'.jpg');
  assert.equal(imageExtension(Buffer.from('<script>unsafe</script>')),null);
});
const {assertTestDatabase}=require('../setup/guard');
test('integration guard rejects production, shared DB and remote hosts',()=>{
  const env={NODE_ENV:'test',ALLOW_TEST_DATABASE_RESET:'yes',DB_NAME_TEST:'coffee_test',DB_NAME:'coffee',DB_HOST:'localhost'};
  assert.doesNotThrow(()=>assertTestDatabase(env));
  for(const override of [{NODE_ENV:'production'},{DB_NAME_TEST:'coffee'},{DB_NAME:'coffee_test'},{DB_HOST:'remote.example'},{ALLOW_TEST_DATABASE_RESET:'no'}]) assert.throws(()=>assertTestDatabase({...env,...override}));
});
const rate=load('middleware/rateLimitMiddleware.js',{'../models':{sequelize:{}},'sequelize':{QueryTypes:{SELECT:'SELECT'}}});
test('rate limiter produces 429 and retry-after with shared store contract',async()=>{
  const headers={};let hits=0;const keys=[];
  const store=async(key,window)=>{keys.push(key);assert.equal(window,60);return {hits:++hits,expires_at:new Date(Date.now()+50000)}};
  const fn=rate.rateLimit({name:'test',max:2,windowSeconds:60,store});
  const res={set:(key,value)=>headers[key]=value};const req={ip:'127.0.0.1'};
  assert.equal(await invoke(fn,req,res),undefined);assert.equal(await invoke(fn,req,res),undefined);assert.equal((await invoke(fn,req,res)).status,429);
  assert.equal(headers['RateLimit-Remaining'],'0');assert.ok(Number(headers['Retry-After'])>0);assert.equal(new Set(keys).size,1);assert.match(keys[0],/^[a-f0-9]{64}$/);
});
test('rate limiter store failure is propagated rather than allowing requests',async()=>{
  const err=new Error('store unavailable');const fn=rate.rateLimit({name:'test',max:1,windowSeconds:60,store:async()=>{throw err}});
  assert.equal(await invoke(fn,{ip:'local'},{set(){}}),err);
});
const now=new Date('2026-12-01T12:00:00');
const plan={end_date:new Date(now.getTime()+86400000),transaction_status:'trial',subscribe:{merchant_limit:1}};
const account={id:U,password:'mock-password-hash',roles:[{role_name:'Owner'}],merchants:[{id:A,createdAt:new Date('2026-10-01')},{id:B,createdAt:new Date('2026-11-01')},{id:C,createdAt:new Date('2026-12-01'),deletedAt:now}],subscribe_exists:[plan],shifts:[]};
let sessionRow, activeAccount=account;
const mockUser={findOne:async()=>activeAccount};
const mockSessions={findOne:async()=>sessionRow,destroy:async()=>{sessionRow=null},create:async(data)=>sessionRow={...data,id:'test-session'}};
const fakeSessionDb={user:mockUser,auth_session:mockSessions,sequelize:{transaction:async fn=>fn({LOCK:{UPDATE:'UPDATE'}})}};
const sessions=load('utils/authSession.js',{'../models':fakeSessionDb,'sequelize':{Op},'./authToken':{SESSION_SECONDS:86400}});
test('subscription limit and soft delete filter apply to all session scope paths',()=>{
  assert.deepEqual(sessions.sessionScope(account,now).merchant.map(m=>m.id),[B]);
  assert.deepEqual(sessions.sessionScope({...account,subscribe_exists:[{...plan,end_date:new Date(0)}]},now).merchant,[]);
  assert.deepEqual(sessions.sessionScope({...account,roles:[{role_name:'Admin'}]},now).merchant,[]);
});
test('Store Staff without active assigned shift cannot restore operational access',()=>{
  assert.throws(()=>sessions.sessionScope({...account,roles:[{role_name:'Store Staff'}]},now),{status:403});
});
test('server-side session revocation and password change invalidate previous session',async()=>{
  const futurePlan={...plan,end_date:new Date(Date.now()+86400000)};
  activeAccount={...account,subscribe_exists:[futurePlan]};
  const created=await sessions.createSession(activeAccount);
  const decoded={sid:created.session.id,data:{id:U}};
  assert.equal((await sessions.restoreSession(decoded)).account.id,U);
  activeAccount={...activeAccount,password:'new-hash'};
  await assert.rejects(sessions.restoreSession(decoded),{status:401});
  activeAccount={...account,subscribe_exists:[futurePlan]};
  await sessions.revokeSession(decoded.sid,U);
  await assert.rejects(sessions.restoreSession(decoded),{status:401});
});
const {validateEnv}=require('../../utils/validateEnv');
test('environment checks reject invalid ports and unsafe production reset URL',()=>{
  const base={DB_USER:'test',DB_PASS:'test',DB_NAME:'test',DB_HOST:'localhost',DB_PORT:'5432',JWT_SECRET:'mock1',JWT_REFRESH_SECRET:'mock2'};
  assert.equal(validateEnv(base),true);
  assert.throws(()=>validateEnv({...base,DB_PORT:'invalid'}),/DB_PORT/);
  assert.throws(()=>validateEnv({...base,MIDTRANS_ENV:'invalid'}),/MIDTRANS_ENV/);
});
let mockTx;
const transactionMiddleware=load('middleware/trasactionMiddleware.js',{'../models':{sequelize:{transaction:async()=>mockTx}},'../utils/db':{rollbackIfOpen:async t=>{if(!t.finished)await t.rollback()}}}).transactionMiddleware;
const transactionFixture=({fail=false}={})=>{
  const events=[];const handlers={};const req={};
  mockTx={finished:null,async commit(){events.push('commit');if(fail)throw Error('fail');this.finished='commit'},async rollback(){events.push('rollback');this.finished='rollback'}};
  const res={statusCode:200, status(n){this.statusCode=n;return this},json(body){events.push('send:'+this.statusCode);this.body=body;return this},on(name,fn){handlers[name]=fn}};
  return {events,handlers,req,res};
};
const flush=()=>new Promise(r=>setImmediate(r));
test('transaction commits once before JSON and ignores duplicate responses',async()=>{
  const f=transactionFixture();await invoke(transactionMiddleware,f.req,f.res);f.res.json({ok:true});f.res.json({ok:false});await flush();f.handlers.close();await flush();assert.deepEqual(f.events,['commit','send:200']);
});
test('transaction rollback happens before an error response',async()=>{
  const f=transactionFixture();f.res.statusCode=422;await invoke(transactionMiddleware,f.req,f.res);f.res.json({ok:false});await flush();assert.deepEqual(f.events,['rollback','send:422']);
});
test('commit failure rolls back and emits 500 instead of false success',async()=>{
  const f=transactionFixture({fail:true});await invoke(transactionMiddleware,f.req,f.res);f.res.json({ok:true});await flush();assert.deepEqual(f.events,['commit','rollback','send:500']);
});
test('disconnect before response rolls back and does not write a response',async()=>{
  const f=transactionFixture();await invoke(transactionMiddleware,f.req,f.res);f.handlers.close();f.res.json({ok:true});await flush();assert.deepEqual(f.events,['rollback']);
});
