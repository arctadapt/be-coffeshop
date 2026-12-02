// Disposable test DB and explicitly synthetic ledger only.
require('../setup/guard').assertTestDatabase();
const request=require('supertest');
const bcrypt=require('bcryptjs');
const {randomUUID}=require('node:crypto');
const db=require('../../models');
const app=require('../../app');
const {findActiveUserSession,createSession}=require('../../utils/authSession');
const {buildTokenPayload,signAccessToken}=require('../../utils/authToken');
const zero={cash:0,qris:0,debit:0,credit:0,transfer:0};
const password='fixture-only-password';
async function fixture(){
 const key='closing-'+randomUUID();
 const merchant=await db.merchant.create({merchant_name:key,logo:'fixture.png',address:'Fixture',merchant_type:'Main'});
 const plan=await db.subscribe.create({name:key,price:100,duration_in_days:30,code_duration:'30 days',summary:'fixture',description:'fixture',image_path:'fixture.png',merchant_limit:1});
 async function member(role,suffix){
  const name=key+'-'+suffix;
  const u=await db.user.create({userName:name,firstName:'Fixture',lastName:suffix,email:name+'@example.invalid',password:await bcrypt.hash(password,10)});
  await u.addMerchant(merchant.id);
  await u.addRole((await db.role.findOne({where:{role_name:role}})).id);
  if(role!=='Store Staff'){
   const subscription=await db.subscribe_exist.create({subscribe_id:plan.id,start_date:new Date(),end_date:new Date(Date.now()+86400000),order_id:name,payment_type:'test',transaction_status:'settlement',gross_amount:100});
   await db.user_subscribe_exist.create({user_id:u.id,subscribe_exist_id:subscription.id});
  }
  return u;
 }
 const owner=await member('Owner','owner'),manager=await member('Store Manager','manager'),cashier=await member('Store Staff','cashier');
 async function token(u){
  const account=await findActiveUserSession(u.id);
  const {session,scope}=await createSession(account);
  return signAccessToken(buildTokenPayload(account,{merchants:scope.merchant}),session.id);
 }
 return {merchant,owner,manager,cashier,token:await token(owner),managerToken:await token(manager)};
}
const auth=(f,method,path,token=f.token)=>request(app)[method]('/v1/pos'+path).set('Authorization','Bearer '+token).set('x-merchant-id',f.merchant.id);
const useTerminal=(f,method,path)=>auth(f,method,path).set('x-pos-terminal-id',f.terminal.id).set('x-pos-terminal-credential',f.terminal.terminal_credential);
async function openedFixture(){
 const f=await fixture();
 const terminal=await auth(f,'post','/terminals').send({label:'Fixture'});
 expect(terminal.status).toBe(201);f.terminal=terminal.body.data;
 expect((await auth(f,'put','/cashiers/'+f.cashier.id+'/pin').send({pin:'001234'})).status).toBe(200);
 const opened=await useTerminal(f,'post','/shifts/open').send({pin:'001234',opening_cash:200000});
 expect(opened.status).toBe(201);f.shift=opened.body.data;
 return f;
}
async function ledger(f,method,kind,amount){
 await db.sequelize.query('INSERT INTO pos_simulated_payment_entries(id,merchant_id,shift_id,method,kind,amount) VALUES (:id,:merchant,:shift,:method,:kind,:amount)',{replacements:{id:randomUUID(),merchant:f.merchant.id,shift:f.shift.id,method,kind,amount}});
}
const oldFlag=process.env.POS_FOUNDATION_ENABLED,oldPepper=process.env.POS_PIN_PEPPER;
beforeAll(()=>{process.env.POS_FOUNDATION_ENABLED='true';process.env.POS_PIN_PEPPER='fixture-only-pepper-never-used-in-prod';});
afterAll(async()=>{if(oldFlag===undefined)delete process.env.POS_FOUNDATION_ENABLED;else process.env.POS_FOUNDATION_ENABLED=oldFlag;if(oldPepper===undefined)delete process.env.POS_PIN_PEPPER;else process.env.POS_PIN_PEPPER=oldPepper;await db.sequelize.close();});
test('blind declaration freezes cash movement; revisions append and final snapshot requires PIN plus reason',async()=>{
 const f=await openedFixture();
 await ledger(f,'cash','receipt',850000);await ledger(f,'cash','refund',25000);await ledger(f,'qris','receipt',1250000);
 const movement=(direction,amount)=>useTerminal(f,'post','/cash-movements').send({idempotency_id:randomUUID(),direction,amount,reason:'Fixture'});
 expect((await movement('in',100000)).status).toBe(201);expect((await movement('out',50000)).status).toBe(201);
 expect((await useTerminal(f,'get','/shifts/closing')).status).toBe(409);
 const snapshotPath='/shifts/'+f.shift.id+'/closing-snapshot';
 expect((await useTerminal(f,'get',snapshotPath)).status).toBe(404);
 const actual={...zero,cash:1070000,qris:1250000};
 expect((await useTerminal(f,'post','/shifts/closing').send({actual:{cash:1070000}})).status).toBe(422);
 const first=await useTerminal(f,'post','/shifts/closing').send({actual});
 expect(first.status).toBe(201);expect(first.body.data).toMatchObject({mode:'simulation',revision:1,expected:{...zero,cash:1075000,qris:1250000},differences:{...zero,cash:-5000},canFinalize:false});
 expect((await movement('in',100)).status).toBe(409);
 expect((await useTerminal(f,'post','/shifts/closing/revise').send({actual})).status).toBe(422);
 const revised=await useTerminal(f,'post','/shifts/closing/revise').send({actual:{...actual,cash:1071000},reason:'Fixture recount'});
 expect(revised.status).toBe(200);expect(revised.body.data.revision).toBe(2);
 const close=(pin,revision,reasons)=>useTerminal(f,'post','/shifts/close').send({pin,revision,reasons});
 expect((await close('009999',2,{cash:'Fixture'})).status).toBe(401);
 expect((await close('001234',1,{cash:'Fixture'})).status).toBe(409);
 expect((await close('001234',2,{})).status).toBe(422);
 const result=await close('001234',2,{cash:'Fixture discrepancy'});
 expect(result.status).toBe(200);expect(result.body.data).toMatchObject({status:'closed',closing_snapshot:{revision:2,mode:'simulation',actual:{...actual,cash:1071000},canFinalize:true}});
 const rows=await db.sequelize.query('SELECT revision,actual FROM pos_closing_declarations WHERE shift_id=:shift ORDER BY revision',{replacements:{shift:f.shift.id},type:db.Sequelize.QueryTypes.SELECT});
 expect(rows).toHaveLength(2);expect(rows[0].actual.cash).toBe(1070000);expect(rows[1].actual.cash).toBe(1071000);
 expect((await useTerminal(f,'get','/shifts/current')).status).toBe(404);
 const read=await useTerminal(f,'get',snapshotPath);
 expect(read.status).toBe(200);expect(read.body.data).toEqual(result.body.data);
 expect((await auth(f,'get',snapshotPath,f.managerToken).set('x-pos-terminal-id',f.terminal.id).set('x-pos-terminal-credential',f.terminal.terminal_credential)).status).toBe(404);
 expect((await auth(f,'get',snapshotPath)).status).toBe(422);
 const renewed=await findActiveUserSession(f.owner.id);const {session,scope}=await createSession(renewed);
 const newToken=signAccessToken(buildTokenPayload(renewed,{merchants:scope.merchant}),session.id);
 expect((await auth(f,'get',snapshotPath,newToken).set('x-pos-terminal-id',f.terminal.id).set('x-pos-terminal-credential',f.terminal.terminal_credential)).status).toBe(404);
});
test('independent manager can mark unresolved cash then recover with verified actual and approval PIN',async()=>{
 const f=await openedFixture();
 expect((await auth(f,'put','/manager/pin',f.managerToken).send({pin:'456789',password})).status).toBe(200);
 const recover=(body,token=f.managerToken)=>auth(f,'post','/shifts/'+f.shift.id+'/recover',token).send(body);
 const body={manager_pin:'456789',reason:'Fixture terminal unavailable'};
 const path='/shifts/recovery-candidates';
 const own=await auth(f,'get',path);expect(own.status).toBe(200);expect(own.body.data).toEqual([]);
 const candidates=await auth(f,'get',path,f.managerToken);expect(candidates.status).toBe(200);
 expect(candidates.body.data).toEqual([expect.objectContaining({id:f.shift.id,status:'active',terminal_label:'Fixture'})]);
 expect(candidates.body.data[0]).not.toHaveProperty('closing_expected');expect(candidates.body.data[0]).not.toHaveProperty('opening_cash');
 const other=await fixture();expect((await auth(other,'get',path)).body.data).toEqual([]);
 expect((await auth(f,'get',path,f.managerToken).set('x-merchant-id',other.merchant.id)).status).toBe(404);
 expect((await recover(body,f.token)).status).toBe(403);
 const pending=await recover(body);expect(pending.status).toBe(200);expect(pending.body.data).toMatchObject({status:'needs_review',reconciled:false});
 const complete=await recover({...body,actual:{...zero,cash:200000},reasons:{}});
 expect(complete.status).toBe(200);expect(complete.body.data).toMatchObject({status:'force_closed',closing_snapshot:{mode:'simulation',actual:{...zero,cash:200000},canFinalize:true,finalized_by:f.manager.id}});
 expect((await recover(body)).status).toBe(404);
 expect((await auth(f,'get',path,f.managerToken)).body.data).toEqual([]);
 const recovered=await useTerminal(f,'get','/shifts/'+f.shift.id+'/closing-snapshot');expect(recovered.status).toBe(200);expect(recovered.body.data).toEqual(complete.body.data);
});

test('shift-bound draft orders use server pricing, revision and idempotency; pending drafts block closing',async()=>{
 const f=await openedFixture(), other=await openedFixture();
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Coffee',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Latte',price:25000});
 const addon=await db.addon.create({product_id:product.id,name:'Extra',type:'extra',price:5000});
 await db.tax.create({merchant_id:f.merchant.id,name:'Tax',percentage:10,is_active:true});
 const catalog=await useTerminal(f,'get','/catalog');expect(catalog.status).toBe(200);
 expect(catalog.body.data.products.map(p=>p.id)).toEqual([product.id]);
 expect((await useTerminal(other,'get','/catalog')).body.data.products).toEqual([]);
 const orderId=randomUUID(),body={idempotency_id:orderId,customer_name:'Fixture customer',order_type:'dine_in',products:[{id:product.id,qty:2,price:1,addons:[{id:addon.id,qty:2,price:1}]}]};
 expect((await useTerminal(other,'post','/orders').send({...body,idempotency_id:randomUUID()})).status).toBe(404);
 const quote=await useTerminal(f,'post','/orders/quote').send(body);expect(quote.status).toBe(200);
 expect(quote.body.data.snapshot.total).toBe(66000);
 expect((await useTerminal(f,'post','/orders').send(body)).status).toBe(409);
 body.quote_hash=quote.body.data.quote_hash;
 await product.update({price:26000});
 expect((await useTerminal(f,'post','/orders').send(body)).status).toBe(409);
 expect((await useTerminal(f,'get','/orders')).body.data.orders).toEqual([]);
 await product.update({price:25000});
 const created=await useTerminal(f,'post','/orders').send(body);expect(created.status).toBe(201);
 expect(created.body.data).toMatchObject({id:orderId,shift_id:f.shift.id,status:'pending',revision:1,snapshot:{subtotal:60000,total_tax:6000,total:66000}});
 expect((await useTerminal(f,'post','/orders').send(body)).status).toBe(200);
 expect((await useTerminal(f,'post','/orders').send({...body,order_type:'takeaway'})).status).toBe(409);
 expect((await useTerminal(other,'get','/orders/'+orderId)).status).toBe(404);
 const list=await useTerminal(f,'get','/orders');expect(list.body.data.orders.map(o=>o.id)).toEqual([orderId]);
 expect((await useTerminal(f,'post','/shifts/closing').send({actual:{...zero,cash:200000}})).status).toBe(409);
 const revised={...body,revision:1,order_type:'takeaway',products:[{id:product.id,qty:1,addons:[]}]};
 const updatedQuote=await useTerminal(f,'post','/orders/quote').send(revised);expect(updatedQuote.status).toBe(200);
 revised.quote_hash=updatedQuote.body.data.quote_hash;
 const edit=await useTerminal(f,'put','/orders/'+orderId).send(revised);expect(edit.status).toBe(200);
 expect(edit.body.data).toMatchObject({order_type:'takeaway',revision:2,snapshot:{total:27500}});
 expect((await useTerminal(f,'put','/orders/'+orderId).send(revised)).status).toBe(409);
 expect((await useTerminal(f,'post','/orders/'+orderId+'/cancel').send({revision:2})).status).toBe(422);
 const cancelled=await useTerminal(f,'post','/orders/'+orderId+'/cancel').send({revision:2,reason:'Fixture cancelled'});
 expect(cancelled.status).toBe(200);expect(cancelled.body.data.status).toBe('cancelled');
 expect((await useTerminal(f,'get','/orders')).body.data.orders).toEqual([]);
 expect((await useTerminal(f,'put','/orders/'+orderId).send({...revised,revision:3})).status).toBe(409);
 expect(await db.transaction.count({where:{merchant_id:f.merchant.id}})).toBe(0);
 expect((await useTerminal(f,'post','/shifts/closing').send({actual:{...zero,cash:200000}})).status).toBe(201);
 expect((await useTerminal(f,'post','/orders').send({...body,idempotency_id:randomUUID()})).status).toBe(409);
});
