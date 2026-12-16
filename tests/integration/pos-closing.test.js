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
async function diningTable(f,label='Meja 01',active=true){
 const table={id:randomUUID(),label};
 await db.sequelize.query('INSERT INTO dining_tables(id,merchant_id,label,qr_token,active) VALUES(:id,:merchant,:label,:token,:active)',{replacements:{...table,merchant:f.merchant.id,token:randomUUID(),active}});
 return table;
}
async function ledger(f,method,kind,amount){
 await db.sequelize.query('INSERT INTO pos_simulated_payment_entries(id,merchant_id,shift_id,method,kind,amount) VALUES (:id,:merchant,:shift,:method,:kind,:amount)',{replacements:{id:randomUUID(),merchant:f.merchant.id,shift:f.shift.id,method,kind,amount}});
}
const oldFlag=process.env.POS_FOUNDATION_ENABLED,oldPepper=process.env.POS_PIN_PEPPER;
beforeAll(()=>{process.env.POS_FOUNDATION_ENABLED='true';process.env.POS_PIN_PEPPER='fixture-only-pepper-never-used-in-prod';});
beforeEach(async()=>{require('../setup/guard').assertTestDatabase();await db.sequelize.query('TRUNCATE TABLE request_rate_limits');});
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
 const table=await diningTable(f),foreignTable=await diningTable(other),inactiveTable=await diningTable(f,'Meja inactive',false);
 const tables=await useTerminal(f,'get','/tables');expect(tables.status).toBe(200);expect(tables.body.data.tables).toEqual([{...table,occupied:false,open_bill:false,occupancy_revision:0}]);
 expect((await useTerminal(other,'get','/tables')).body.data.tables).toEqual([{...foreignTable,occupied:false,open_bill:false,occupancy_revision:0}]);
 const orderId=randomUUID(),body={idempotency_id:orderId,customer_name:'Fixture customer',order_type:'dine_in',table_id:table.id,products:[{id:product.id,qty:2,price:1,addons:[{id:addon.id,qty:2,price:1}]}]};
 expect((await useTerminal(other,'post','/orders').send({...body,idempotency_id:randomUUID(),table_id:foreignTable.id})).status).toBe(404);
 for(const table_id of [undefined,foreignTable.id,inactiveTable.id])expect((await useTerminal(f,'post','/orders/quote').send({...body,table_id})).status).toBe(422);
 const quote=await useTerminal(f,'post','/orders/quote').send(body);expect(quote.status).toBe(200);
 expect(quote.body.data.snapshot.total).toBe(66000);expect(quote.body.data.snapshot.table).toEqual(table);
 expect((await useTerminal(f,'post','/orders').send(body)).status).toBe(409);
 body.quote_hash=quote.body.data.quote_hash;
 await product.update({price:26000});
 expect((await useTerminal(f,'post','/orders').send(body)).status).toBe(409);
 expect((await useTerminal(f,'get','/orders')).body.data.orders).toEqual([]);
 await product.update({price:25000});
 const created=await useTerminal(f,'post','/orders').send(body);expect(created.status).toBe(201);
 expect(created.body.data).toMatchObject({id:orderId,shift_id:f.shift.id,status:'pending',revision:1,snapshot:{table,subtotal:60000,total_tax:6000,total:66000}});
 expect((await useTerminal(f,'post','/orders').send(body)).status).toBe(200);
 expect((await useTerminal(f,'post','/orders').send({...body,order_type:'takeaway',table_id:undefined})).status).toBe(409);
 expect((await useTerminal(other,'get','/orders/'+orderId)).status).toBe(404);
 const list=await useTerminal(f,'get','/orders');expect(list.body.data.orders.map(o=>o.id)).toEqual([orderId]);
 expect((await useTerminal(f,'get','/tables')).body.data.tables).toEqual([{...table,occupied:true,open_bill:true,occupancy_revision:1}]);
 expect((await useTerminal(f,'post','/tables/'+table.id+'/release').send({revision:1})).status).toBe(409);
 const duplicateId=randomUUID(),duplicateBody={...body,idempotency_id:duplicateId};
 const duplicateQuote=await useTerminal(f,'post','/orders/quote').send(duplicateBody);expect(duplicateQuote.status).toBe(200);
 expect((await useTerminal(f,'post','/orders').send({...duplicateBody,quote_hash:duplicateQuote.body.data.quote_hash})).status).toBe(409);
 // The database independently rejects duplicates even if a caller bypasses the controller.
 await expect(db.sequelize.query("INSERT INTO pos_order_drafts(id,merchant_id,shift_id,service_shift_id,cashier_user_id,customer_name,order_type,initial_request_hash,snapshot) SELECT :duplicate,merchant_id,shift_id,service_shift_id,cashier_user_id,customer_name,order_type,initial_request_hash,snapshot FROM pos_order_drafts WHERE id=:original",{replacements:{duplicate:randomUUID(),original:orderId}})).rejects.toMatchObject({parent:{code:'23505',constraint:'pos_one_open_bill_per_table'}});

 expect((await useTerminal(f,'post','/shifts/closing').send({actual:{...zero,cash:200000}})).status).toBe(409);
 const revised={...body,revision:1,order_type:'takeaway',table_id:undefined,products:[{id:product.id,qty:1,addons:[]}]};
 const updatedQuote=await useTerminal(f,'post','/orders/quote').send(revised);expect(updatedQuote.status).toBe(200);
 revised.quote_hash=updatedQuote.body.data.quote_hash;
 const edit=await useTerminal(f,'put','/orders/'+orderId).send(revised);expect(edit.status).toBe(200);
 expect(edit.body.data).toMatchObject({order_type:'takeaway',revision:2,snapshot:{total:27500}});expect(edit.body.data.snapshot).not.toHaveProperty('table');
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

test('manual QA split payment locks the order, records net receipts and reconciles the receiving shift',async()=>{
 const f=await openedFixture(),other=await openedFixture();
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Coffee',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Fixture drink',price:100000});
 const table=await diningTable(f);
 const orderId=randomUUID(),body={idempotency_id:orderId,customer_name:'Fixture payment',order_type:'dine_in',table_id:table.id,products:[{id:product.id,qty:1,addons:[]}]};
 const quoted=await useTerminal(f,'post','/orders/quote').send(body);
 expect(quoted.status).toBe(200);body.quote_hash=quoted.body.data.quote_hash;
 const created=await useTerminal(f,'post','/orders').send(body);expect(created.status).toBe(201);
 const path='/orders/'+orderId+'/payments';
 const pay=(values)=>useTerminal(f,'post',path).send(values);
 const initial=await useTerminal(f,'get',path);expect(initial.status).toBe(200);
 expect(initial.body.data).toMatchObject({total:100000,paid:0,remaining:100000,mode:'manual_qa'});
 expect((await useTerminal(other,'get',path)).status).toBe(404);
 const first={idempotency_id:randomUUID(),revision:1,mode:'manual_qa',confirmed:true,method:'qris',tendered:20000,reference:'fixture-qr-'+randomUUID()};
 expect((await pay({...first,confirmed:false})).status).toBe(422);
 expect((await pay({...first,mode:'gateway'})).status).toBe(422);
 expect((await pay({...first,tendered:100001})).status).toBe(422);
 expect((await pay({...first,reference:''})).status).toBe(422);
 const partial=await pay(first);expect(partial.status).toBe(201);
 expect(partial.body.data).toMatchObject({paid:20000,remaining:80000,order:{status:'pending',revision:2}});
 expect((await useTerminal(f,'get','/orders')).body.data.orders[0].payment_received).toBe(20000);
 const replay=await pay(first);expect(replay.status).toBe(200);expect(replay.body.data).toEqual(partial.body.data);
 expect((await pay({...first,tendered:21000})).status).toBe(409);
 expect((await pay({...first,idempotency_id:randomUUID(),revision:2})).status).toBe(409);
 expect((await useTerminal(f,'put','/orders/'+orderId).send({...body,revision:2})).status).toBe(409);
 expect((await useTerminal(f,'post','/orders/'+orderId+'/cancel').send({revision:2,reason:'Fixture'})).status).toBe(409);
 expect((await useTerminal(f,'post','/shifts/closing').send({actual:{...zero,cash:200000}})).status).toBe(409);
 let revision=2;
 for(const method of ['debit','credit','transfer']){
  const entry=await pay({idempotency_id:randomUUID(),revision,mode:'manual_qa',confirmed:true,method,tendered:10000,reference:'fixture-'+method+'-'+randomUUID()});
  expect(entry.status).toBe(201);revision++;
 }
 const cash={idempotency_id:randomUUID(),revision,mode:'manual_qa',confirmed:true,method:'cash',tendered:60000};
 const concurrent=await Promise.all([pay(cash),pay({...cash,idempotency_id:randomUUID()})]);
 expect(concurrent.map(r=>r.status).sort()).toEqual([201,409]);
 const final=concurrent.find(r=>r.status===201).body.data;
 expect(final).toMatchObject({total:100000,paid:100000,remaining:0,order:{status:'paid',revision:6,snapshot:{table}}});
 expect(final.payments.find(p=>p.method==='cash')).toMatchObject({amount:'50000',tendered:'60000',change_amount:'10000',shift_id:f.shift.id});
 expect((await useTerminal(f,'get','/orders')).body.data.orders).toEqual([]);
 const occupiedTable=(await useTerminal(f,'get','/tables')).body.data.tables[0];
 expect(occupiedTable).toMatchObject({id:table.id,occupied:true,open_bill:false});
 expect((await useTerminal(other,'post','/tables/'+table.id+'/release').send({revision:occupiedTable.occupancy_revision})).status).toBe(404);
 expect((await useTerminal(f,'post','/tables/'+table.id+'/release').send({revision:0})).status).toBe(409);
 const released=await useTerminal(f,'post','/tables/'+table.id+'/release').send({revision:occupiedTable.occupancy_revision});
 expect(released.status).toBe(200);expect(released.body.data).toMatchObject({id:table.id,occupied:false,open_bill:false});
 const actual={cash:250000,qris:20000,debit:10000,credit:10000,transfer:10000};
 const declaration=await useTerminal(f,'post','/shifts/closing').send({actual});
 expect(declaration.status).toBe(201);expect(declaration.body.data).toMatchObject({mode:'manual_qa',expected:actual,actual,differences:zero});
 const closing=await useTerminal(f,'post','/shifts/close').send({pin:'001234',revision:1,reasons:{}});
 expect(closing.status).toBe(200);expect(closing.body.data.closing_snapshot).toMatchObject({mode:'manual_qa',expected:actual,canFinalize:true});
});

async function refundableFixture(partial=false){
 const f=await openedFixture();
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Refund fixture',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Fixture drink',price:100000});
 const orderId=randomUUID(),body={idempotency_id:orderId,customer_name:'Fixture refund',order_type:'takeaway',products:[{id:product.id,qty:1,addons:[]}]};
 const quote=await useTerminal(f,'post','/orders/quote').send(body);expect(quote.status).toBe(200);body.quote_hash=quote.body.data.quote_hash;
 expect((await useTerminal(f,'post','/orders').send(body)).status).toBe(201);
 const path='/orders/'+orderId+'/payments';
 const cash=await useTerminal(f,'post',path).send({idempotency_id:randomUUID(),revision:1,mode:'manual_qa',confirmed:true,method:'cash',tendered:40000});
 expect(cash.status).toBe(201);
 const qris=await useTerminal(f,'post',path).send({idempotency_id:randomUUID(),revision:2,mode:'manual_qa',confirmed:true,method:'qris',tendered:partial?20000:60000,reference:'fixture-'+randomUUID()});
 expect(qris.status).toBe(201);
 expect((await auth(f,'put','/manager/pin',f.managerToken).send({pin:'456789',password})).status).toBe(200);
 return {...f,orderId,payments:qris.body.data.payments};
}
test('manager refund is scoped, bounded, idempotent and netted against original shift',async()=>{
 const f=await refundableFixture(),other=await openedFixture();
 const path='/orders/'+f.orderId+'/refunds';
 const get=(token=f.managerToken)=>auth(f,'get',path,token);
 const refund=body=>auth(f,'post',path,f.managerToken).send(body);
 const list=await auth(f,'get','/refund-candidates',f.managerToken);expect(list.status).toBe(200);expect(list.body.data.orders.map(o=>o.id)).toContain(f.orderId);
 expect((await get(f.token)).status).toBe(403);
 expect((await auth(other,'get',path)).status).toBe(404);
 const initial=await get();expect(initial.status).toBe(200);expect(initial.body.data).toMatchObject({paid:100000,refunded:0,refundable:100000});
 const cash=f.payments.find(p=>p.method==='cash'),qris=f.payments.find(p=>p.method==='qris');
 const request={idempotency_id:randomUUID(),kind:'refund',revision:3,manager_pin:'456789',reason:'Fixture refund',mode:'manual_qa',confirmed:true,entries:[{payment_id:cash.id,amount:10000},{payment_id:qris.id,amount:15000,reference:'refund-'+randomUUID()}]};
 expect((await refund({...request,manager_pin:'009999'})).status).toBe(401);
 expect((await refund({...request,entries:[{payment_id:cash.id,amount:40001}]})).status).toBe(422);
 const applied=await refund(request);expect(applied.status).toBe(201);expect(applied.body.data).toMatchObject({paid:100000,refunded:25000,refundable:75000,order:{status:'paid',revision:4}});
 const replay=await refund(request);expect(replay.status).toBe(200);expect(replay.body.data).toEqual(applied.body.data);
 const actual={...zero,cash:230000,qris:45000};
 const closing=await useTerminal(f,'post','/shifts/closing').send({actual});expect(closing.status).toBe(201);
 expect(closing.body.data).toMatchObject({expected:actual,differences:zero,components:{received:{...zero,cash:40000,qris:60000},refunded:{...zero,cash:10000,qris:15000}}});
 expect((await get()).status).toBe(409);
});
test('void of partially paid order is all-or-nothing and unlocks closing without deleting receipts',async()=>{
 const f=await refundableFixture(true),path='/orders/'+f.orderId+'/refunds';
 const cash=f.payments.find(p=>p.method==='cash'),qris=f.payments.find(p=>p.method==='qris');
 const request={idempotency_id:randomUUID(),kind:'void',revision:3,manager_pin:'456789',reason:'Fixture void',mode:'manual_qa',confirmed:true,entries:[{payment_id:cash.id,amount:40000},{payment_id:qris.id,amount:20000,reference:'void-'+randomUUID()}]};
 const refund=body=>auth(f,'post',path,f.managerToken).send(body);
 expect((await refund({...request,kind:'refund'})).status).toBe(409);
 expect((await refund({...request,entries:[request.entries[0]]})).status).toBe(422);
 const result=await refund(request);expect(result.status).toBe(201);expect(result.body.data).toMatchObject({paid:60000,refunded:60000,refundable:0,order:{status:'voided',revision:4}});
 expect((await useTerminal(f,'get','/orders')).body.data.orders).toEqual([]);
 const detail=await useTerminal(f,'get','/orders/'+f.orderId+'/payments');expect(detail.body.data.remaining).toBe(0);expect(detail.body.data.payments).toHaveLength(2);
 const actual={...zero,cash:200000};const closing=await useTerminal(f,'post','/shifts/closing').send({actual});expect(closing.status).toBe(201);expect(closing.body.data.expected).toEqual(actual);
});

test('paid order creates exactly two print jobs and print attempt results preserve history',async()=>{
 const f=await openedFixture(),other=await openedFixture();
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Print fixture',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Fixture latte',price:25000});
 const addon=await db.addon.create({product_id:product.id,name:'Fixture shot',type:'extra',price:5000});
 const orderId=randomUUID(),body={idempotency_id:orderId,customer_name:'Fixture print',order_type:'takeaway',products:[{id:product.id,qty:2,addons:[{id:addon.id,qty:2}]}]};
 const quote=await useTerminal(f,'post','/orders/quote').send(body);expect(quote.status).toBe(200);body.quote_hash=quote.body.data.quote_hash;
 expect((await useTerminal(f,'post','/orders').send(body)).status).toBe(201);
 const queue=()=>useTerminal(f,'get','/print-jobs');
 expect((await queue()).body.data.jobs).toEqual([]);
 const path='/orders/'+orderId+'/payments';
 const first={idempotency_id:randomUUID(),revision:1,mode:'manual_qa',confirmed:true,method:'cash',tendered:10000};
 expect((await useTerminal(f,'post',path).send(first)).status).toBe(201);
 expect((await queue()).body.data.jobs).toEqual([]);
 const final={...first,idempotency_id:randomUUID(),revision:2,tendered:60000};
 expect((await useTerminal(f,'post',path).send(final)).status).toBe(201);
 expect((await useTerminal(f,'post',path).send(final)).status).toBe(200);
 const jobs=(await queue()).body.data.jobs;expect(jobs).toHaveLength(2);
 const ticket=jobs.find(j=>j.kind==='kitchen_ticket'),receipt=jobs.find(j=>j.kind==='paid_receipt');
 expect(ticket.printable).toBe(true);expect(receipt.printable).toBe(true);
 const kitchen=(await useTerminal(f,'get','/print-jobs/'+ticket.id)).body.data.job.snapshot;
 expect(kitchen.products).toEqual([{name:'Fixture latte',qty:2,addons:[{name:'Fixture shot',qty:2}]}]);
 expect(kitchen).not.toHaveProperty('payments');expect(kitchen).not.toHaveProperty('total');
 const paid=(await useTerminal(f,'get','/print-jobs/'+receipt.id)).body.data.job.snapshot;
 expect(paid.total).toBe(60000);expect(paid.payments.map(p=>p.amount).sort()).toEqual([10000,50000]);
 expect(paid.payments.reduce((s,p)=>s+p.change_amount,0)).toBe(10000);
 expect((await useTerminal(other,'get','/print-jobs/'+ticket.id)).status).toBe(404);
 const base='/print-jobs/'+ticket.id+'/attempts',firstId=randomUUID();
 const claim=await useTerminal(f,'post',base).send({idempotency_id:firstId});expect(claim.status).toBe(201);expect(claim.body.data).toMatchObject({created:true,attempt:{attempt_no:1,status:'started'}});
 const replay=await useTerminal(f,'post',base).send({idempotency_id:firstId});expect(replay.status).toBe(200);expect(replay.body.data.created).toBe(false);
 expect((await useTerminal(f,'post',base).send({idempotency_id:randomUUID(),reason:'Fixture duplicate'})).status).toBe(409);
 expect((await useTerminal(f,'post','/shifts/closing').send({actual:{...zero,cash:260000}})).status).toBe(409);
 const result=base+'/'+firstId+'/result';
 expect((await useTerminal(f,'post',result).send({status:'unknown'})).status).toBe(422);
 expect((await useTerminal(f,'post',result).send({status:'unknown',note:'Printer output not verified'})).status).toBe(200);
 expect((await useTerminal(f,'post',result).send({status:'unknown',note:'Printer output not verified'})).status).toBe(200);
 expect((await useTerminal(f,'post',result).send({status:'confirmed'})).status).toBe(409);
 expect((await useTerminal(f,'post',base).send({idempotency_id:randomUUID()})).status).toBe(422);
 const secondId=randomUUID();
 const copy=await useTerminal(f,'post',base).send({idempotency_id:secondId,reason:'Fixture reprint'});expect(copy.status).toBe(201);expect(copy.body.data.attempt.attempt_no).toBe(2);
 expect((await useTerminal(f,'post',base+'/'+secondId+'/result').send({status:'confirmed'})).status).toBe(200);
 const history=(await useTerminal(f,'get','/print-jobs/'+ticket.id)).body.data.attempts;
 expect(history.map(a=>a.status)).toEqual(['confirmed','unknown']);
 expect((await useTerminal(f,'post','/shifts/closing').send({actual:{...zero,cash:260000}})).status).toBe(201);
});

test('confirmed closing queues partial order and successor receives only new payment',async()=>{
 const f=await openedFixture(),other=await openedFixture(),source=f.shift.id;
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Handover fixture',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Fixture drink',price:100000});
 const orderId=randomUUID(),body={idempotency_id:orderId,customer_name:'Fixture handover',order_type:'takeaway',products:[{id:product.id,qty:1,addons:[]}]};
 const quote=await useTerminal(f,'post','/orders/quote').send(body);expect(quote.status).toBe(200);body.quote_hash=quote.body.data.quote_hash;
 expect((await useTerminal(f,'post','/orders').send(body)).status).toBe(201);
 const path='/orders/'+orderId+'/payments';
 const first={idempotency_id:randomUUID(),revision:1,mode:'manual_qa',confirmed:true,method:'cash',tendered:40000};
 expect((await useTerminal(f,'post',path).send(first)).status).toBe(201);
 const actual={...zero,cash:240000};
 const preview=await useTerminal(f,'get','/handovers/closing-preview');expect(preview.status).toBe(200);
 expect(preview.body.data).toMatchObject({shift_id:source,pending_count:1,blocked_order_count:0,unresolved_gateway_count:0,open_print_count:0,requires_handover:true,can_queue:true,orders:[{id:orderId,total:'100000',paid:'40000',revision:2,gateway_unresolved:false}]});
 expect(preview.body.data).not.toHaveProperty('expected');expect(preview.body.data).not.toHaveProperty('opening_cash');
 expect((await useTerminal(other,'get','/handovers/closing-preview')).body.data.pending_count).toBe(0);
 expect((await useTerminal(f,'post','/shifts/closing').send({actual})).status).toBe(409);
 expect((await useTerminal(f,'post','/shifts/closing').send({actual,daily_close:true})).status).toBe(409);
 const closing=await useTerminal(f,'post','/shifts/closing').send({actual,handover_open_orders:true});
 expect(closing.status).toBe(201);expect(closing.body.data.expected).toEqual(actual);
 expect((await useTerminal(f,'post','/shifts/close').send({pin:'001234',revision:1,reasons:{}})).status).toBe(200);
 const next=await useTerminal(f,'post','/shifts/open').send({pin:'001234',opening_cash:200000});expect(next.status).toBe(201);f.shift=next.body.data;
 expect(f.shift.id).not.toBe(source);
 expect((await useTerminal(f,'get',path)).status).toBe(404);
 expect((await useTerminal(other,'get','/handovers')).body.data.orders).toEqual([]);
 const queued=await useTerminal(f,'get','/handovers');expect(queued.status).toBe(200);
 expect(queued.body.data.orders).toHaveLength(1);
 const h=queued.body.data.orders[0];expect(h).toMatchObject({order_id:orderId,source_shift_id:source,queued_revision:3,total:'100000',paid:'40000'});
 const claimPath='/handovers/'+h.id+'/claim',claim={revision:3,confirmed:true};
 expect((await useTerminal(other,'post',claimPath).send(claim)).status).toBe(404);
 expect((await useTerminal(f,'post',claimPath).send(claim)).status).toBe(201);
 expect((await useTerminal(f,'post',claimPath).send(claim)).status).toBe(200);
 const current=await useTerminal(f,'get',path);expect(current.body.data).toMatchObject({paid:40000,remaining:60000,order:{shift_id:source,service_shift_id:f.shift.id,revision:4}});
 expect((await useTerminal(f,'post',path).send(first)).status).toBe(409);
 const final=await useTerminal(f,'post',path).send({idempotency_id:randomUUID(),revision:4,mode:'manual_qa',confirmed:true,method:'qris',tendered:60000,reference:'fixture-'+randomUUID()});
 expect(final.status).toBe(201);expect(final.body.data).toMatchObject({paid:100000,remaining:0,order:{status:'paid',shift_id:source,service_shift_id:f.shift.id}});
 expect(final.body.data.payments.map(p=>p.shift_id)).toEqual([source,f.shift.id]);
 const jobs=(await useTerminal(f,'get','/print-jobs')).body.data.jobs;expect(jobs).toHaveLength(2);
 const receipt=jobs.find(j=>j.kind==='paid_receipt');expect((await useTerminal(f,'get','/print-jobs/'+receipt.id)).body.data.job.snapshot.payments).toHaveLength(2);
 const nextActual={...zero,cash:200000,qris:60000};
 const dayPath='/daily-closings/'+f.shift.business_date;
 const beforeDaily=await auth(f,'get',dayPath+'/preview',f.managerToken);expect(beforeDaily.status).toBe(200);expect(beforeDaily.body.data.summary).toBeNull();expect(beforeDaily.body.data.blockers).toContain('unresolved_shifts');
 const nextClosing=await useTerminal(f,'post','/shifts/closing').send({actual:nextActual,daily_close:true});expect(nextClosing.status).toBe(201);expect(nextClosing.body.data.expected).toEqual(nextActual);
 const [closingBranch]=await db.sequelize.query('SELECT operating_status FROM pos_branch_settings WHERE merchant_id=:merchant',{replacements:{merchant:f.merchant.id},type:db.Sequelize.QueryTypes.SELECT});expect(closingBranch.operating_status).toBe('closing');
 expect((await useTerminal(f,'post','/shifts/close').send({pin:'001234',revision:1,reasons:{}})).status).toBe(409);
 const finished=await useTerminal(f,'post','/shifts/close').send({pin:'001234',revision:1,reasons:{},daily_close_confirmed:true});expect(finished.status).toBe(200);
 const daily=finished.body.data.daily_closing;expect(daily.snapshot).toMatchObject({business_date:f.shift.business_date,source_shift_id:f.shift.id,total:{shift_count:2,net_revenue:100000,opening_cash:400000,received:{...zero,cash:40000,qris:60000},drawer_expected:{...zero,cash:440000,qris:60000},drawer_actual:{...zero,cash:440000,qris:60000},discrepancy_shift_count:0}});
 const report=await auth(f,'get',dayPath,f.managerToken);expect(report.status).toBe(200);expect(report.body.data.id).toBe(daily.id);expect(report.body.data.snapshot).toEqual(daily.snapshot);
 expect((await auth(other,'get',dayPath)).status).toBe(404);
 // Verify the date lock from an independently authenticated fixture session.
 expect((await auth(f,'post','/shifts/open',f.managerToken).set('x-pos-terminal-id',f.terminal.id).set('x-pos-terminal-credential',f.terminal.terminal_credential).send({pin:'001234',opening_cash:200000})).status).toBe(409);
 const [closedBranch]=await db.sequelize.query('SELECT operating_status FROM pos_branch_settings WHERE merchant_id=:merchant',{replacements:{merchant:f.merchant.id},type:db.Sequelize.QueryTypes.SELECT});expect(closedBranch.operating_status).toBe('closed');
});

test('append after partial payment preserves original prices and payment ledger, rejects stale revision',async()=>{
 const f=await refundableFixture(true),other=await openedFixture();
 const path='/orders/'+f.orderId;
 const original=(await useTerminal(f,'get',path)).body.data;
 const productId=original.snapshot.products[0].id;
 await db.product.update({price:120000},{where:{id:productId}});
 const body={revision:original.revision,products:[{id:productId,qty:1,addons:[]}]};
 const quote=await useTerminal(f,'post',path+'/append/quote').send(body);
 expect(quote.status).toBe(200);
 expect(quote.body.data).toMatchObject({payment_received:60000,remaining:160000,snapshot:{total:220000}});
 expect(quote.body.data.snapshot.products[0]).toEqual(original.snapshot.products[0]);
 expect((await useTerminal(other,'post',path+'/append/quote').send(body)).status).toBe(404);
 const request={...body,quote_hash:quote.body.data.quote_hash};
 expect((await useTerminal(f,'post',path+'/append').send({...request,quote_hash:'bad'})).status).toBe(409);
 const appended=await useTerminal(f,'post',path+'/append').send(request);
 expect(appended.status).toBe(200);expect(appended.body.data).toMatchObject({revision:original.revision+1,payment_received:60000,snapshot:{total:220000}});
 expect((await useTerminal(f,'post',path+'/append').send(request)).status).toBe(409);
 const payment=(await useTerminal(f,'get',path+'/payments')).body.data;
 expect(payment.payments).toEqual(f.payments);expect(payment.remaining).toBe(160000);
 const final=await useTerminal(f,'post',path+'/payments').send({idempotency_id:randomUUID(),revision:appended.body.data.revision,mode:'manual_qa',confirmed:true,method:'cash',tendered:160000});
 expect(final.status).toBe(201);expect(final.body.data.order.status).toBe('paid');
 expect((await useTerminal(f,'post',path+'/append/quote').send({...body,revision:final.body.data.order.revision})).status).toBe(409);
});

test('table move and merge preserve partial payment identity and reject stale or doubly paid bills',async()=>{
 const f=await openedFixture(),other=await openedFixture();
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Table fixture',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Drink',price:50000});
 const a=await diningTable(f,'A'),b=await diningTable(f,'B'),c=await diningTable(f,'C'),foreign=await diningTable(other,'Foreign');
 async function order(table){const body={idempotency_id:randomUUID(),customer_name:'Fixture guest',order_type:'dine_in',table_id:table.id,products:[{id:product.id,qty:1,addons:[]}]};const quote=await useTerminal(f,'post','/orders/quote').send(body);expect(quote.status).toBe(200);const saved=await useTerminal(f,'post','/orders').send({...body,quote_hash:quote.body.data.quote_hash});expect(saved.status).toBe(201);return saved.body.data;}
 async function pay(o){const r=await useTerminal(f,'post','/orders/'+o.id+'/payments').send({idempotency_id:randomUUID(),revision:o.revision,mode:'manual_qa',confirmed:true,method:'cash',tendered:10000});expect(r.status).toBe(201);return r.body.data;}
 const first=await order(a),second=await order(b),paid=await pay(first);
 const path='/orders/'+first.id;
 const move={revision:paid.order.revision,table_id:c.id,table_revision:0};
 expect((await useTerminal(f,'post',path+'/move-table').send({...move,table_id:foreign.id})).status).toBe(404);
 expect((await useTerminal(f,'post',path+'/move-table').send({...move,table_id:b.id})).status).toBe(409);
 const moved=await useTerminal(f,'post',path+'/move-table').send(move);expect(moved.status).toBe(200);expect(moved.body.data).toMatchObject({id:first.id,payment_received:10000,snapshot:{table:c,total:50000}});
 expect((await useTerminal(f,'post',path+'/move-table').send(move)).status).toBe(409);
 const merge={revision:moved.body.data.revision,target_order_id:second.id,target_revision:second.revision};
 const merged=await useTerminal(f,'post',path+'/merge-table').send(merge);expect(merged.status).toBe(200);
 expect(merged.body.data).toMatchObject({absorbed_order_id:second.id,order:{id:first.id,payment_received:10000,snapshot:{table:b,total:100000}}});
 const archive=(await useTerminal(f,'get','/orders/'+second.id)).body.data;expect(archive).toMatchObject({status:'cancelled',snapshot:{merged_into:first.id,total:50000}});
 const summary=(await useTerminal(f,'get',path+'/payments')).body.data;expect(summary.payments).toEqual(paid.payments);expect(summary.remaining).toBe(90000);
 const third=await order(c),p3=await pay(third);
 expect((await useTerminal(f,'post',path+'/merge-table').send({revision:merged.body.data.order.revision,target_order_id:third.id,target_revision:p3.order.revision})).status).toBe(409);
 expect((await useTerminal(f,'get','/orders')).body.data.orders).toHaveLength(2);
});

test('kitchen confirmation is idempotent, additions contain only new lines and queue transitions are scoped',async()=>{
 const f=await openedFixture(),other=await openedFixture();
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Kitchen fixture',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Drink',price:50000});
 const table=await diningTable(f),destination=await diningTable(f,'B');
 const body={idempotency_id:randomUUID(),customer_name:'Kitchen guest',order_type:'dine_in',table_id:table.id,products:[{id:product.id,qty:1,addons:[]}]};
 const q=await useTerminal(f,'post','/orders/quote').send(body);
 const created=await useTerminal(f,'post','/orders').send({...body,quote_hash:q.body.data.quote_hash});expect(created.status).toBe(201);
 const path='/orders/'+created.body.data.id,queue='/kitchen/tickets';
 expect((await useTerminal(f,'post',path+'/kitchen/confirm').send({revision:1})).status).toBe(201);
 expect((await useTerminal(f,'post',path+'/kitchen/confirm').send({revision:1})).status).toBe(200);
 expect((await useTerminal(f,'put',path).send({...body,revision:1,quote_hash:q.body.data.quote_hash})).status).toBe(409);
 expect((await useTerminal(f,'post',path+'/cancel').send({revision:1,reason:'Fixture'})).status).toBe(409);
 const additional={revision:1,products:[{id:product.id,qty:2,addons:[]}]};
 const aq=await useTerminal(f,'post',path+'/append/quote').send(additional);
 const add=await useTerminal(f,'post',path+'/append').send({...additional,quote_hash:aq.body.data.quote_hash});expect(add.status).toBe(200);
 let tickets=(await useTerminal(f,'get',queue)).body.data.tickets;
 expect(tickets).toHaveLength(2);expect(tickets.find(v=>v.kind==='initial').snapshot.products[0].qty).toBe(1);expect(tickets.find(v=>v.kind==='addition').snapshot.products[0].qty).toBe(2);
 expect((await useTerminal(other,'get',queue)).body.data.tickets).toEqual([]);
 const move=await useTerminal(f,'post',path+'/move-table').send({revision:2,table_id:destination.id,table_revision:0});expect(move.status).toBe(200);
 tickets=(await useTerminal(f,'get',queue)).body.data.tickets;
 expect(tickets.every(v=>v.table_info.id===destination.id&&v.notice)).toBe(true);
 const ticket=tickets[0],statusPath=queue+'/'+ticket.id+'/status';
 expect((await useTerminal(other,'post',statusPath).send({revision:ticket.revision,status:'preparing'})).status).toBe(404);
 expect((await useTerminal(f,'post',statusPath).send({revision:ticket.revision,status:'ready'})).status).toBe(409);
 const accepted=await useTerminal(f,'post',statusPath).send({revision:ticket.revision,status:'preparing'});expect(accepted.status).toBe(200);
 expect((await useTerminal(f,'post',statusPath).send({revision:ticket.revision,status:'preparing'})).status).toBe(409);
 const ready=await useTerminal(f,'post',statusPath).send({revision:accepted.body.data.revision,status:'ready'});expect(ready.status).toBe(200);
 expect((await useTerminal(f,'post',statusPath).send({revision:ready.body.data.revision,status:'delivered'})).status).toBe(200);
 expect((await useTerminal(f,'get',queue)).body.data.tickets).toHaveLength(1);
});

test('manual payment channel validates merchant, method, active state and preserves replay',async()=>{
 const f=await openedFixture(),other=await openedFixture();
 const category=await db.category.create({merchant_id:f.merchant.id,name:'EDC fixture',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Drink',price:50000});
 const channelBody={method:'qris',provider:'Bank A',terminal_label:'EDC 01'};
 const channel=await auth(f,'post','/payment-channels').send(channelBody);expect(channel.status).toBe(201);
 const foreign=await auth(other,'post','/payment-channels').send(channelBody);expect(foreign.status).toBe(201);
 const debit=await auth(f,'post','/payment-channels').send({...channelBody,method:'debit'});expect(debit.status).toBe(201);
 const body={idempotency_id:randomUUID(),customer_name:'Fixture guest',order_type:'takeaway',products:[{id:product.id,qty:1,addons:[]}]};
 const q=await useTerminal(f,'post','/orders/quote').send(body);
 expect((await useTerminal(f,'post','/orders').send({...body,quote_hash:q.body.data.quote_hash})).status).toBe(201);
 const path='/orders/'+body.idempotency_id+'/payments',pay=b=>useTerminal(f,'post',path).send(b);
 const p={idempotency_id:randomUUID(),revision:1,mode:'manual_qa',confirmed:true,method:'qris',tendered:20000,reference:'fixture-channel-'+randomUUID()};
 expect((await pay(p)).status).toBe(422);
 expect((await pay({...p,channel_id:foreign.body.data.id})).status).toBe(422);
 expect((await pay({...p,channel_id:debit.body.data.id})).status).toBe(422);
 expect((await auth(f,'get','/shifts/'+f.shift.id+'/payment-channels')).status).toBe(409);
 const request={...p,channel_id:channel.body.data.id};
 const paid=await pay(request);expect(paid.status).toBe(201);expect(paid.body.data.payments[0]).toMatchObject({channel_id:channel.body.data.id,channel_snapshot:{provider:'Bank A',terminal_label:'EDC 01'}});
 expect((await auth(f,'post','/payment-channels/'+channel.body.data.id+'/disable')).status).toBe(200);
 expect((await pay(request)).status).toBe(200);
 expect((await pay({...request,idempotency_id:randomUUID(),revision:2,reference:'new-'+randomUUID()})).status).toBe(422);
});

test('channel blind closing requires complete declaration and catches offsetting discrepancies',async()=>{
 const f=await openedFixture();
 const a=await auth(f,'post','/payment-channels').send({method:'qris',provider:'Bank A',terminal_label:'EDC 01'});
 const b=await auth(f,'post','/payment-channels').send({method:'qris',provider:'Bank B',terminal_label:'EDC 02'});
 expect(a.status).toBe(201);expect(b.status).toBe(201);
 const fields=await useTerminal(f,'get','/shifts/closing/channels');expect(fields.status).toBe(200);
 expect(fields.body.data.channels.every(c=>!Object.hasOwn(c,'expected'))).toBe(true);
 const actual={cash:Number(f.shift.opening_cash),qris:0,debit:0,credit:0,transfer:0};
 const counts=Object.fromEntries(fields.body.data.channels.map(c=>[c.key,0]));
 expect((await useTerminal(f,'post','/shifts/closing').send({actual})).status).toBe(422);
 const bad={...counts,[a.body.data.id]:1000};
 expect((await useTerminal(f,'post','/shifts/closing').send({actual,actual_channels:bad})).status).toBe(422);
 const offset={...bad,[b.body.data.id]:-1000};
 const c=await useTerminal(f,'post','/shifts/closing').send({actual,actual_channels:offset});
 expect(c.status).toBe(201);expect(c.body.data.channels.filter(x=>x.missing_reason)).toHaveLength(2);expect(c.body.data.canFinalize).toBe(false);
 const revised=await useTerminal(f,'post','/shifts/closing/revise').send({actual,actual_channels:counts,reason:'Recount'});
 expect(revised.status).toBe(200);expect(revised.body.data.revision).toBe(2);expect(revised.body.data.channels.every(x=>x.difference===0)).toBe(true);
});

test('cash-only closing derives noncash ledger on server and labels settlement unverified',async()=>{
 const f=await openedFixture();
 const channel=await auth(f,'post','/payment-channels').send({method:'qris',provider:'Bank A',terminal_label:'EDC 01'});expect(channel.status).toBe(201);
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Cash only fixture',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Drink',price:50000});
 const body={idempotency_id:randomUUID(),customer_name:'Fixture',order_type:'takeaway',products:[{id:product.id,qty:1,addons:[]}]};
 const q=await useTerminal(f,'post','/orders/quote').send(body);
 expect((await useTerminal(f,'post','/orders').send({...body,quote_hash:q.body.data.quote_hash})).status).toBe(201);
 expect((await useTerminal(f,'post','/orders/'+body.idempotency_id+'/payments').send({idempotency_id:randomUUID(),revision:1,mode:'manual_qa',confirmed:true,method:'qris',tendered:50000,reference:'cash-only-'+randomUUID(),channel_id:channel.body.data.id})).status).toBe(201);
 const review=await useTerminal(f,'get','/shifts/payment-review');
 expect(review.status).toBe(200);
 expect(review.body.data).toMatchObject({summary:{bill_count:1,entry_count:1,net:'50000'},entries:[{kind:'payment',method:'qris',amount:'50000',bill_status:'paid',channel_snapshot:{provider:'Bank A'}}],unresolved_gateway_count:0,noncash_settlement_verified:false});
 expect(review.body.data.channels).toMatchObject([{method:'qris',received:'50000',refunded:'0',net:'50000'}]);
 expect(review.body.data).not.toHaveProperty('expected');expect(review.body.data).not.toHaveProperty('opening_cash');
 const other=await openedFixture();expect((await useTerminal(other,'get','/shifts/payment-review')).body.data.entries).toEqual([]);
 const cash=Number(f.shift.opening_cash);
 const closing=await useTerminal(f,'post','/shifts/closing').send({actual_cash:cash-1000});
 expect(closing.status).toBe(201);expect(closing.body.data).toMatchObject({actual_source:'cash_count_ledger_noncash',noncash_settlement_verified:false,expected:{qris:50000},actual:{qris:50000},differences:{cash:-1000},canFinalize:false,channels:[]});
 expect(closing.body.data.channel_ledger.find(c=>c.key===channel.body.data.id).expected).toBe(50000);
 expect((await useTerminal(f,'post','/shifts/closing/revise').send({actual_cash:cash,reason:'Count again'})).body.data).toMatchObject({revision:2,canFinalize:true,actual_source:'cash_count_ledger_noncash'});
});

test('canonical QRIS status credits once, records observations and quarantines late settlement',async()=>{
 const gateway=require('../../utils/posQrisSandbox');
 const guard=jest.spyOn(gateway,'guard').mockImplementation(()=>{});
 const status=jest.spyOn(gateway,'status');
 const signature=jest.spyOn(gateway,'verifyNotification').mockReturnValue(true);
 try{
  const f=await openedFixture();
  const category=await db.category.create({merchant_id:f.merchant.id,name:'Gateway fixture',unique_id:randomUUID()});
  const product=await db.product.create({category_id:category.id,name:'Drink',price:50000});
  async function order(){const body={idempotency_id:randomUUID(),customer_name:'Gateway guest',order_type:'takeaway',products:[{id:product.id,qty:1,addons:[]}]};const q=await useTerminal(f,'post','/orders/quote').send(body);const saved=await useTerminal(f,'post','/orders').send({...body,quote_hash:q.body.data.quote_hash});expect(saved.status).toBe(201);return body.idempotency_id;}
  async function reserve(orderId){const attempt=randomUUID(),gatewayOrder='POS-'+attempt;await db.sequelize.query("INSERT INTO pos_qris_attempts(id,merchant_id,order_id,shift_id,cashier_user_id,actor_id,order_revision,amount,gateway_order_id) VALUES(:attempt,:merchant,:order,:shift,:cashier,:actor,1,50000,:gateway)",{replacements:{attempt,merchant:f.merchant.id,order:orderId,shift:f.shift.id,cashier:f.cashier.id,actor:f.owner.id,gateway:gatewayOrder}});return {id:attempt,remote:{order_id:gatewayOrder,gross_amount:'50000.00',currency:'IDR',payment_type:'qris',transaction_id:randomUUID(),transaction_status:'settlement',status_code:'200',fraud_status:'accept'}};}
  const first=await order(),a=await reserve(first);
  const webhook=()=>request(app).post('/v1/pos/gateway/qris/webhook').send({order_id:a.remote.order_id});
  signature.mockReturnValueOnce(false);expect((await webhook()).status).toBe(403);
  status.mockResolvedValue({remote:a.remote,state:'settled'});
  expect((await webhook()).status).toBe(200);expect((await webhook()).status).toBe(200);
  const detail=await useTerminal(f,'get','/orders/'+first+'/payments');expect(detail.body.data.payments).toHaveLength(1);expect(detail.body.data.paid).toBe(50000);
  const [audit]=await db.sequelize.query("SELECT count(*)::int AS count FROM pos_audit_events WHERE merchant_id=:merchant AND event_type='payment.gateway_status_verified' AND details->>'attempt_id'=:attempt",{replacements:{merchant:f.merchant.id,attempt:a.id},type:db.Sequelize.QueryTypes.SELECT});expect(audit.count).toBe(1);
  const second=await order(),b=await reserve(second),path='/orders/'+second+'/qris/'+b.id+'/reconcile';
  status.mockResolvedValue({remote:{...b.remote,transaction_status:'expire',status_code:'202'},state:'failed'});
  const expired=await useTerminal(f,'post',path);expect(expired.status).toBe(200);expect(expired.body.data).toMatchObject({status:'failed',last_remote_status:'expire'});
  status.mockResolvedValue({remote:b.remote,state:'settled'});
  const late=await useTerminal(f,'post',path);expect(late.status).toBe(200);expect(late.body.data).toMatchObject({status:'review',last_remote_status:'settlement',review_reason:'late_settlement_after_failure',payment_id:null});
  const secondDetail=await useTerminal(f,'get','/orders/'+second+'/payments');expect(secondDetail.body.data.payments).toHaveLength(0);
  expect((await useTerminal(f,'post','/shifts/closing').send({actual_cash:200000})).status).toBe(409);
  expect((await auth(f,'put','/manager/pin',f.managerToken).send({pin:'456789',password})).status).toBe(200);
  const resolvePath='/gateway/qris/'+b.id+'/accept-late-settlement';
  const approval={manager_pin:'456789',reason:'Verified late settlement on original open bill',confirmed:true};
  expect((await auth(f,'post',resolvePath).send(approval)).status).toBe(403);
  expect((await auth(f,'post',resolvePath,f.managerToken).send({...approval,manager_pin:'111111'})).status).toBe(401);
  status.mockResolvedValue({remote:{...b.remote,transaction_status:'expire',status_code:'202'},state:'failed'});
  expect((await auth(f,'post',resolvePath,f.managerToken).send(approval)).status).toBe(409);
  status.mockResolvedValue({remote:b.remote,state:'settled'});
  const accepted=await auth(f,'post',resolvePath,f.managerToken).send(approval);
  expect(accepted.status).toBe(200);expect(accepted.body.data).toMatchObject({status:'settled',review_reason:null,late_settlement_eligible:false});
  const replay=await auth(f,'post',resolvePath,f.managerToken).send(approval);expect(replay.status).toBe(200);expect(replay.body.data.payment_id).toBe(accepted.body.data.payment_id);
  const final=await useTerminal(f,'get','/orders/'+second+'/payments');expect(final.body.data.payments).toHaveLength(1);expect(final.body.data.paid).toBe(50000);
  const [resolved]=await db.sequelize.query('SELECT count(*)::int AS count FROM pos_gateway_resolutions WHERE merchant_id=:merchant AND attempt_id=:attempt',{replacements:{merchant:f.merchant.id,attempt:b.id},type:db.Sequelize.QueryTypes.SELECT});expect(resolved.count).toBe(1);
  // Separate case, outside the preceding approval scenario's PIN rate-limit window.
  await db.sequelize.query('TRUNCATE TABLE request_rate_limits');
  const third=await order(),z=await reserve(third),zPath='/orders/'+third+'/qris/'+z.id+'/reconcile';
  status.mockResolvedValue({remote:{...z.remote,transaction_status:'expire',status_code:'202'},state:'failed'});
  expect((await useTerminal(f,'post',zPath)).status).toBe(200);
  const release=await auth(f,'post','/gateway/qris/'+z.id+'/release',f.managerToken).send({manager_pin:'456789',reason:'Verified expiry',confirmed:true});expect(release.status).toBe(200);
  status.mockResolvedValue({remote:z.remote,state:'settled'});
  const lateReleased=await useTerminal(f,'post',zPath);expect(lateReleased.body.data).toMatchObject({status:'review',review_reason:'late_settlement_after_release',late_settlement_eligible:false});
  expect((await auth(f,'post','/gateway/qris/'+z.id+'/accept-late-settlement',f.managerToken).send(approval)).status).toBe(409);
  expect((await useTerminal(f,'get','/orders/'+third+'/payments')).body.data.payments).toHaveLength(0);
 }finally{guard.mockRestore();status.mockRestore();signature.mockRestore();}
});

test('manager line void updates unstarted kitchen ticket and preserves payment and original snapshot',async()=>{
 const f=await openedFixture();
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Void fixture',unique_id:randomUUID()});
 const a=await db.product.create({category_id:category.id,name:'Drink A',price:50000});
 const b=await db.product.create({category_id:category.id,name:'Drink B',price:30000});
 const body={idempotency_id:randomUUID(),customer_name:'Void guest',order_type:'takeaway',products:[{id:a.id,qty:1,addons:[]},{id:b.id,qty:1,addons:[]}]};
 const q=await useTerminal(f,'post','/orders/quote').send(body);
 expect((await useTerminal(f,'post','/orders').send({...body,quote_hash:q.body.data.quote_hash})).status).toBe(201);
 const path='/orders/'+body.idempotency_id;
 expect((await useTerminal(f,'post',path+'/kitchen/confirm').send({revision:1})).status).toBe(201);
 const pay=await useTerminal(f,'post',path+'/payments').send({idempotency_id:randomUUID(),revision:1,mode:'manual_qa',confirmed:true,method:'cash',tendered:20000});expect(pay.status).toBe(201);
 expect((await auth(f,'put','/manager/pin',f.managerToken).send({pin:'456789',password})).status).toBe(200);
 const list=await auth(f,'get','/void-candidates',f.managerToken);expect(list.body.data.orders.map(o=>o.id)).toContain(body.idempotency_id);
 const detail=await auth(f,'get',path+'/voids',f.managerToken);expect(detail.body.data).toMatchObject({paid:20000,blocked:false,order:{revision:2,products:[{name:'Drink A',kitchen_status:'new'},{name:'Drink B',kitchen_status:'new'}]}});
 const approval={idempotency_id:randomUUID(),kind:'line',line_index:1,revision:2,manager_pin:'456789',reason:'Customer changed order',confirmed:true};
 const voidLine=(request,token=f.managerToken)=>auth(f,'post',path+'/voids',token).send(request);
 expect((await voidLine(approval,f.token)).status).toBe(403);
 const result=await voidLine(approval);expect(result.status).toBe(201);expect(result.body.data).toMatchObject({status:'pending',revision:3,previous_total:80000,total:50000,paid:20000,remaining:30000});
 expect((await voidLine(approval)).status).toBe(200);
 expect((await voidLine({...approval,reason:'Different reason'})).status).toBe(409);
 const after=await useTerminal(f,'get',path+'/payments');expect(after.body.data.payments).toEqual(pay.body.data.payments);expect(after.body.data.remaining).toBe(30000);
 const queue=(await useTerminal(f,'get','/kitchen/tickets')).body.data.tickets;expect(queue).toHaveLength(1);expect(queue[0]).toMatchObject({status:'new',snapshot:{products:[{name:'Drink A',qty:1}]}});expect(queue[0].notice).toContain('Drink B');
 const [audit]=await db.sequelize.query('SELECT before_snapshot,after_snapshot FROM pos_order_voids WHERE id=:id',{replacements:{id:approval.idempotency_id},type:db.Sequelize.QueryTypes.SELECT});expect(audit.before_snapshot.products).toHaveLength(2);expect(audit.after_snapshot.products).toHaveLength(1);
});

test('quantity void records exact excess cash refund with original receipts intact',async()=>{
 const f=await openedFixture();
 const category=await db.category.create({merchant_id:f.merchant.id,name:'Quantity fixture',unique_id:randomUUID()});
 const product=await db.product.create({category_id:category.id,name:'Drink',price:30000});
 const body={idempotency_id:randomUUID(),customer_name:'Quantity guest',order_type:'takeaway',products:[{id:product.id,qty:3,addons:[]}]};
 const q=await useTerminal(f,'post','/orders/quote').send(body);
 expect((await useTerminal(f,'post','/orders').send({...body,quote_hash:q.body.data.quote_hash})).status).toBe(201);
 const path='/orders/'+body.idempotency_id;
 expect((await useTerminal(f,'post',path+'/kitchen/confirm').send({revision:1})).status).toBe(201);
 const pay=await useTerminal(f,'post',path+'/payments').send({idempotency_id:randomUUID(),revision:1,mode:'manual_qa',confirmed:true,method:'cash',tendered:80000});expect(pay.status).toBe(201);
 expect((await auth(f,'put','/manager/pin',f.managerToken).send({pin:'456789',password})).status).toBe(200);
 const approval={idempotency_id:randomUUID(),kind:'line',line_index:0,quantity:2,revision:2,refund_cash:50000,manager_pin:'456789',reason:'Customer reduced quantity; cash refund QA',confirmed:true};
 const voidLine=body=>auth(f,'post',path+'/voids',f.managerToken).send(body);
 expect((await voidLine({...approval,refund_cash:49000})).status).toBe(422);
 const result=await voidLine(approval);expect(result.status).toBe(201);expect(result.body.data).toMatchObject({status:'paid',previous_total:90000,total:30000,paid:80000,refund_amount:50000,net_paid:30000,remaining:0});
 expect((await voidLine(approval)).status).toBe(200);
 const after=await useTerminal(f,'get',path+'/payments');expect(after.status).toBe(200);expect(after.body.data).toMatchObject({total:30000,paid:80000,refunded:50000,net_paid:30000,remaining:0});expect(after.body.data.payments).toEqual(pay.body.data.payments);
 const queue=(await useTerminal(f,'get','/kitchen/tickets')).body.data.tickets;expect(queue[0].snapshot.products).toMatchObject([{name:'Drink',qty:1}]);
 const [print]=await db.sequelize.query("SELECT snapshot FROM pos_print_jobs WHERE order_id=:order AND kind='paid_receipt'",{replacements:{order:body.idempotency_id},type:db.Sequelize.QueryTypes.SELECT});expect(print.snapshot).toMatchObject({total:30000,item_void_refund_total:50000});
 const closing=await useTerminal(f,'post','/shifts/closing').send({actual_cash:230000});expect(closing.status).toBe(201);expect(closing.body.data).toMatchObject({expected:{cash:230000},canFinalize:true});
});
