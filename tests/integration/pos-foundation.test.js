// Synthetic records in disposable local PostgreSQL only.
require('../setup/guard').assertTestDatabase();
const request=require('supertest');
const bcrypt=require('bcryptjs');
const {randomUUID}=require('node:crypto');
const db=require('../../models');
const app=require('../../app');
const path='/v1/pos';
async function fixture(){
  const key='pos-'+randomUUID();
  const merchant=await db.merchant.create({merchant_name:key,logo:'fixture.png',address:'Fixture',merchant_type:'Main'});
  async function member(roleName,suffix){
    const name=key+'-'+suffix;
    const user=await db.user.create({userName:name,firstName:'Test',lastName:suffix,email:name+'@example.invalid',password:await bcrypt.hash('fixture-only-password',10)});
    await user.addMerchant(merchant.id);
    await user.addRole((await db.role.findOne({where:{role_name:roleName}})).id);
    return user;
  }
  const owner=await member('Owner','owner');
  const cashier=await member('Store Staff','cashier');
  const plan=await db.subscribe.create({name:key,price:100,duration_in_days:30,code_duration:'30 days',summary:'fixture',description:'fixture',image_path:'fixture.png',merchant_limit:1});
  const subscription=await db.subscribe_exist.create({subscribe_id:plan.id,start_date:new Date(),end_date:new Date(Date.now()+86400000),order_id:key,payment_type:'test',transaction_status:'settlement',gross_amount:100});
  await db.user_subscribe_exist.create({user_id:owner.id,subscribe_exist_id:subscription.id});
  async function login(){
    const result=await request(app).post('/v1/auth/login').send({userName:owner.userName,password:'fixture-only-password'});
    expect(result.status).toBe(200);
    return result.body.data.token;
  }
  return {merchant,owner,cashier,login,token:await login()};
}
const auth=(f,method,suffix,token=f.token)=>request(app)[method](path+suffix).set('Authorization','Bearer '+token).set('x-merchant-id',f.merchant.id);
const terminalAuth=(f,method,suffix,terminal,token=f.token)=>auth(f,method,suffix,token).set('x-pos-terminal-id',terminal.id).set('x-pos-terminal-credential',terminal.terminal_credential);
const oldFlag=process.env.POS_FOUNDATION_ENABLED,oldPepper=process.env.POS_PIN_PEPPER;
let a,b;
beforeAll(async()=>{
  // Isolate fixture requests from earlier suites; production rate limiting is unchanged.
  require('../setup/guard').assertTestDatabase();
  await db.sequelize.query('TRUNCATE TABLE request_rate_limits');
  process.env.POS_FOUNDATION_ENABLED='true';
  process.env.POS_PIN_PEPPER='fixture-only-pepper-never-used-in-prod';
  a=await fixture();b=await fixture();
});
afterAll(async()=>{
  if(oldFlag===undefined)delete process.env.POS_FOUNDATION_ENABLED;else process.env.POS_FOUNDATION_ENABLED=oldFlag;
  if(oldPepper===undefined)delete process.env.POS_PIN_PEPPER;else process.env.POS_PIN_PEPPER=oldPepper;
  await db.sequelize.close();
});
test('local guard and authenticated tenant membership are required',async()=>{
  process.env.POS_FOUNDATION_ENABLED='false';
  try{expect((await auth(a,'get','/terminals')).status).toBe(404);}finally{process.env.POS_FOUNDATION_ENABLED='true';}
  expect((await request(app).get(path+'/terminals')).status).toBe(401);
  expect((await auth(a,'get','/terminals').set('x-merchant-id',b.merchant.id)).status).toBe(404);
});
test('terminal, PIN, shift, session and cash movement invariants',async()=>{
  const created=await auth(a,'post','/terminals').send({label:'Fixture POS'});
  expect(created.status).toBe(201);
  const terminal=created.body.data;
  expect(terminal.terminal_credential).toMatch(/^[a-f0-9]{64}$/);
  expect(terminal).not.toHaveProperty('credential_hash');
  const list=await auth(a,'get','/terminals');
  expect(list.status).toBe(200);
  expect(list.body.data[0]).not.toHaveProperty('terminal_credential');
  expect(list.body.data[0]).not.toHaveProperty('credential_hash');
  const cross=await auth(a,'put','/cashiers/'+b.cashier.id+'/pin').send({pin:'001234'});
  expect(cross.status).toBe(404);
  const pin=await auth(a,'put','/cashiers/'+a.cashier.id+'/pin').send({pin:'001234'});
  expect(pin.status).toBe(200);
  expect(pin.body.data).not.toHaveProperty('pin_hash');
  expect(pin.body.data).not.toHaveProperty('pin_lookup_hash');
  const wrong=await terminalAuth(a,'post','/shifts/open',terminal).send({pin:'009999',opening_cash:200000});
  expect(wrong.status).toBe(401);
  const opened=await terminalAuth(a,'post','/shifts/open',terminal).send({pin:'001234',opening_cash:200000});
  expect(opened.status).toBe(201);
  expect(opened.body.data).toMatchObject({cashier_user_id:a.cashier.id,terminal_id:terminal.id,status:'active'});
  expect(Number(opened.body.data.opening_cash)).toBe(200000);
  expect((await terminalAuth(a,'post','/shifts/open',terminal).send({pin:'001234',opening_cash:0})).status).toBe(409);
  expect((await auth(a,'delete','/terminals/'+terminal.id)).status).toBe(409);
  expect((await auth(a,'put','/cashiers/'+a.cashier.id+'/pin').send({pin:'001235'})).status).toBe(409);
  const otherToken=await a.login();
  expect((await terminalAuth(a,'get','/shifts/current',terminal,otherToken)).status).toBe(404);
  expect((await terminalAuth(a,'get','/shifts/current',{...terminal,terminal_credential:'0'.repeat(64)})).status).toBe(401);
  expect((await terminalAuth(a,'get','/shifts/current',terminal)).status).toBe(200);
  const body={idempotency_id:randomUUID(),direction:'out',amount:15000,reason:'Fixture expense'};
  const first=await terminalAuth(a,'post','/cash-movements',terminal).send(body);
  expect(first.status).toBe(201);
  const replay=await terminalAuth(a,'post','/cash-movements',terminal).send(body);
  expect(replay.status).toBe(200);
  expect(replay.body.data.id).toBe(first.body.data.id);
  expect((await terminalAuth(a,'post','/cash-movements',terminal).send({...body,amount:15001})).status).toBe(409);
  const [counts]=await db.sequelize.query('SELECT count(*)::int AS count FROM pos_cash_movements WHERE shift_id=:shift',{replacements:{shift:opened.body.data.id},type:db.Sequelize.QueryTypes.SELECT});
  expect(counts.count).toBe(1);
});
