'use strict';
const {randomUUID}=require('node:crypto');
const {QueryTypes}=require('sequelize');
const {sequelize}=require('../models');
const {findManagedUser,assertMerchant}=require('../utils/tenantScope');
const {businessDate,rupiah,pinFormat,expectedClosing,reconcile,METHODS}=require('../utils/posFoundation');
const bcrypt=require('bcryptjs');
const {user}=require('../models');
const {assertCashier}=require('./posCashierAccessController');
const {fail,makePin,verifyPin,pinLookup,newTerminalCredential,verifyTerminal,makeManagerPin,verifyManagerPin}=require('../utils/posSecurity');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=value=>{if(typeof value!=='string'||!uuid.test(value))throw fail(422);return value;};
const clean=(value,max)=>{if(typeof value!=='string'||!value.trim()||value.trim().length>max||/[\x00-\x1f\x7f]/.test(value))throw fail(422);return value.trim();};
const select=(sql,replacements,transaction)=>sequelize.query(sql,{replacements,transaction,type:QueryTypes.SELECT,logging:false});
const exec=(sql,replacements,transaction)=>sequelize.query(sql,{replacements,transaction,logging:false});
const tx=async(req,fn)=>sequelize.transaction(async t=>{
  assertMerchant(req.user,req.merchantId);
  const [merchant]=await select('SELECT id FROM merchants WHERE id=:merchant AND "deletedAt" IS NULL FOR UPDATE',{merchant:req.merchantId},t);
  if(!merchant)throw fail(404);
  // Recheck the session inside the merchant transaction; logout/revocation must not race a POS write.
  const [live]=await select('SELECT id FROM auth_sessions WHERE id=:session AND user_id=:actor AND expires_at>now() FOR SHARE',base(req),t);
  if(!live)throw fail(401);
  if(req.posCashierRoute)await assertCashier(req,t,select,base,staffIsActive,req.posCashierRoute==='shared');
  return fn(t);
});
const base=req=>({merchant:req.merchantId,actor:req.user.id,session:id(req.sessionId)});
const handle=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(e){next(e);}};
const audit=(req,event,details,t,shift=null)=>exec('INSERT INTO pos_audit_events (id,merchant_id,actor_id,shift_id,event_type,details) VALUES (:id,:merchant,:actor,:shift,:event,CAST(:details AS jsonb))',{...base(req),id:randomUUID(),shift,event,details:JSON.stringify(details)},t);
const terminalFields='id,label,active,created_at,revoked_at';
const shiftFields='id,merchant_id,terminal_id,cashier_id,cashier_user_id,business_date,status,opening_cash,opened_at';
const activeStatuses="('active','closing','needs_review')";
const staffIsActive=async(req,userId,t)=>{
  const rows=await select(`SELECT u.id FROM users u JOIN merchant_users mu ON mu.user_id=u.id JOIN role_users ru ON ru.user_id=u.id JOIN roles r ON r.id=ru.role_id WHERE u.id=:user AND mu.merchant_id=:merchant AND u."deletedAt" IS NULL AND r.role_name='Store Staff' AND (SELECT count(*) FROM role_users WHERE user_id=u.id)=1 LIMIT 1`,{...base(req),user:userId},t);
  if(!rows.length)throw fail(404);
};
const terminal=async(req,t)=>{
  const terminalId=id(req.get('x-pos-terminal-id'));
  const [row]=await select('SELECT id,credential_hash FROM pos_terminals WHERE merchant_id=:merchant AND id=:terminal AND active=true AND revoked_at IS NULL FOR UPDATE',{...base(req),terminal:terminalId},t);
  if(!row||!verifyTerminal(req.get('x-pos-terminal-credential'),row.credential_hash))throw fail(401);
  return row.id;
};
const shift=async(req,t,terminalId)=>{
  const [row]=await select(`SELECT ${shiftFields} FROM pos_shifts WHERE merchant_id=:merchant AND terminal_id=:terminal AND opened_by=:actor AND opened_session_id=:session AND status IN ${activeStatuses} FOR UPDATE`,{...base(req),terminal:terminalId},t);
  if(!row)throw fail(404);
  await staffIsActive(req,row.cashier_user_id,t);
  if(req.user.role==='Store Staff'&&row.cashier_user_id!==req.user.id)throw fail(403);
  return row;
};
const listTerminals=handle(async(req,res)=>{
  const rows=await select('SELECT '+terminalFields+' FROM pos_terminals WHERE merchant_id=:merchant ORDER BY created_at DESC,id LIMIT 100',base(req));
  res.sendSuccess(rows,'POS terminals');
});
const createTerminal=handle(async(req,res)=>{
  const label=clean(req.body?.label,80), credential=newTerminalCredential();
  const row=await tx(req,async t=>{
    const [item]=await select('INSERT INTO pos_terminals (id,merchant_id,label,credential_hash) VALUES (:id,:merchant,:label,:hash) ON CONFLICT DO NOTHING RETURNING '+terminalFields,{...base(req),id:randomUUID(),label,hash:credential.hash},t);
    if(!item)throw fail(409);
    await audit(req,'terminal.registered',{terminal_id:item.id},t);return item;
  });
  // Provisioning credential is deliberately returned once, never in list, audit or logs.
  res.sendSuccess({...row,terminal_credential:credential.token},'Terminal registered',201);
});
const revokeTerminal=handle(async(req,res)=>{
  const terminalId=id(req.params.id);
  const row=await tx(req,async t=>{
    const args={...base(req),terminal:terminalId};
    const [busy]=await select(`SELECT id FROM pos_shifts WHERE merchant_id=:merchant AND terminal_id=:terminal AND status IN ${activeStatuses}`,args,t);
    if(busy)throw fail(409);
    const [item]=await select('UPDATE pos_terminals SET active=false,revoked_at=now() WHERE merchant_id=:merchant AND id=:terminal AND active=true RETURNING '+terminalFields,args,t);
    if(!item)throw fail(404);
    await audit(req,'terminal.revoked',{terminal_id:item.id},t);return item;
  });
  res.sendSuccess(row,'Terminal revoked');
});
const setPin=handle(async(req,res)=>{
  const userId=id(req.params.userId);
  if(!pinFormat(req.body?.pin))throw fail(422);
  const secret=await makePin(req.merchantId,req.body.pin);
  const row=await tx(req,async t=>{
    const managed=await findManagedUser(req.user,userId,{merchantId:req.merchantId,transaction:t});
    if(managed.roles[0].role_name!=='Store Staff')throw fail(404);
    await staffIsActive(req,userId,t);
    const args={...base(req),user:userId,id:randomUUID(),...secret};
    const [kitchen]=await select('SELECT user_id FROM pos_kitchen_staff WHERE merchant_id=:merchant AND user_id=:user AND active=true',args,t);if(kitchen)throw fail(409);
    const [busy]=await select(`SELECT id FROM pos_shifts WHERE cashier_user_id=:user AND status IN ${activeStatuses}`,args,t);
    if(busy)throw fail(409);
    // A lookup collision within this branch must not reset another cashier.
    const [collision]=await select('SELECT id FROM pos_cashiers WHERE merchant_id=:merchant AND pin_lookup_hash=:lookup AND user_id<>:user',args,t);
    if(collision)throw fail(409);
    const [item]=await select('INSERT INTO pos_cashiers (id,merchant_id,user_id,pin_hash,pin_lookup_hash) VALUES (:id,:merchant,:user,:hash,:lookup) ON CONFLICT (merchant_id,user_id) DO UPDATE SET pin_hash=EXCLUDED.pin_hash,pin_lookup_hash=EXCLUDED.pin_lookup_hash,active=true,updated_at=now() RETURNING id,user_id,active,updated_at',args,t);
    await audit(req,'cashier.pin_set',{cashier_id:item.id,user_id:userId},t);return item;
  });
  res.sendSuccess(row,'Cashier PIN configured');
});
const openShift=handle(async(req,res)=>{
  const opening=rupiah(req.body?.opening_cash),pin=req.body?.pin;
  if(!pinFormat(pin))throw fail(422);
  const row=await tx(req,async t=>{
    const terminalId=await terminal(req,t);
    const args={...base(req),terminal:terminalId,lookup:pinLookup(req.merchantId,pin)};
    const [cashier]=await select('SELECT id,user_id,pin_hash FROM pos_cashiers WHERE merchant_id=:merchant AND pin_lookup_hash=:lookup AND active=true FOR UPDATE',args,t);
    if(!cashier||(req.user.role==='Store Staff'&&cashier.user_id!==req.user.id)||!await verifyPin(req.merchantId,pin,cashier.pin_hash))throw fail(401);
    await staffIsActive(req,cashier.user_id,t);
    const [kitchen]=await select('SELECT user_id FROM pos_kitchen_staff WHERE merchant_id=:merchant AND user_id=:user AND active=true',{...args,user:cashier.user_id},t);if(kitchen)throw fail(409);
    const [busy]=await select(`SELECT id FROM pos_shifts WHERE (terminal_id=:terminal OR cashier_user_id=:user) AND status IN ${activeStatuses}`,{...args,user:cashier.user_id},t);
    if(busy)throw fail(409);
    await exec('INSERT INTO pos_branch_settings (merchant_id) VALUES (:merchant) ON CONFLICT DO NOTHING',args,t);
    const [settings]=await select('SELECT timezone,to_char(business_day_cutoff,\'HH24:MI\') AS cutoff,operating_status FROM pos_branch_settings WHERE merchant_id=:merchant FOR UPDATE',args,t);
    if(settings.operating_status==='closing')throw fail(409);
    const day=businessDate(new Date(),settings.timezone,settings.cutoff);
    const [dailyClosed]=await select('SELECT id FROM pos_daily_closings WHERE merchant_id=:merchant AND business_date >= :day LIMIT 1',{...args,day},t);
    if(dailyClosed)throw fail(409);
    const [item]=await select('INSERT INTO pos_shifts (id,merchant_id,terminal_id,cashier_id,cashier_user_id,opened_by,opened_session_id,business_date,opening_cash) VALUES (:id,:merchant,:terminal,:cashier,:user,:actor,:session,:day,:opening) ON CONFLICT DO NOTHING RETURNING '+shiftFields,{...args,id:randomUUID(),cashier:cashier.id,user:cashier.user_id,day,opening},t);
    if(!item)throw fail(409);
    await exec("UPDATE pos_branch_settings SET operating_status='open',updated_at=now() WHERE merchant_id=:merchant",args,t);
    await audit(req,'shift.opened',{terminal_id:terminalId,cashier_id:cashier.id,opening_cash:opening},t,item.id);
    return item;
  });
  res.sendSuccess(row,'Shift opened',201);
});
const currentShift=handle(async(req,res)=>{
  const row=await tx(req,async t=>shift(req,t,await terminal(req,t)));
  res.sendSuccess(row,'Current shift');
});
const cashMovement=handle(async(req,res)=>{
  const direction=req.body?.direction,amount=rupiah(req.body?.amount),reason=clean(req.body?.reason,500),movementId=id(req.body?.idempotency_id);
  if(!['in','out'].includes(direction)||amount===0)throw fail(422);
  const result=await tx(req,async t=>{
    const current=await shift(req,t,await terminal(req,t));
    if(current.status!=='active')throw fail(409);
    const args={...base(req),id:movementId,shift:current.id,cashier:current.cashier_user_id,direction,amount,reason};
    const fields='id,shift_id,direction,amount,reason,created_at';
    const [item]=await select('INSERT INTO pos_cash_movements (id,merchant_id,shift_id,actor_id,direction,amount,reason) VALUES (:id,:merchant,:shift,:cashier,:direction,:amount,:reason) ON CONFLICT DO NOTHING RETURNING '+fields,args,t);
    if(item){await audit(req,'cash_movement.recorded',{movement_id:item.id,direction,amount},t,current.id);return {item,created:true};}
    const [old]=await select('SELECT '+fields+' FROM pos_cash_movements WHERE id=:id AND merchant_id=:merchant AND shift_id=:shift',args,t);
    if(!old||old.direction!==direction||Number(old.amount)!==amount||old.reason!==reason)throw fail(409);
    return {item:old,created:false};
  });
  res.sendSuccess(result.item,'Cash movement recorded',result.created?201:200);
});
// Closing isolates old synthetic fixtures from the shift-attributed manual QA payment ledger.
const {channelExpected,validateChannelActual,compareChannels}=require('../utils/posChannelClosing');
const zero=()=>Object.fromEntries(METHODS.map(method=>[method,0]));
function actualValues(input){return reconcile(zero(),input).actual;}
async function computeClosing(req,current,t){
  const args={...base(req),shift:current.id};
  // Legacy orders have no shift attribution. Never infer their contribution is zero.
  const [legacy]=await select('SELECT id FROM transactions WHERE merchant_id=:merchant LIMIT 1',args,t);
  if(legacy)throw fail(409);
  const totals=await select('SELECT method,kind,SUM(amount)::text AS total FROM pos_simulated_payment_entries WHERE merchant_id=:merchant AND shift_id=:shift GROUP BY method,kind',args,t);
  const attributed=await select('SELECT method,SUM(amount)::text AS total FROM pos_payments WHERE merchant_id=:merchant AND shift_id=:shift GROUP BY method',args,t);
  const refunds=await select('SELECT method,SUM(amount)::text AS total FROM pos_refunds WHERE merchant_id=:merchant AND shift_id=:shift GROUP BY method',args,t);
  if(totals.length&&(attributed.length||refunds.length))throw fail(409);
  const received=zero(),refunded=zero();
  for(const row of attributed)received[row.method]=rupiah(Number(row.total));
  for(const row of refunds)refunded[row.method]=rupiah(Number(row.total));
  for(const row of totals)(row.kind==='receipt'?received:refunded)[row.method]=rupiah(Number(row.total));
  const cash=await select('SELECT direction,SUM(amount)::text AS total FROM pos_cash_movements WHERE merchant_id=:merchant AND shift_id=:shift GROUP BY direction',args,t);
  const movement={in:0,out:0};
  for(const row of cash)movement[row.direction]=rupiah(Number(row.total));
  const inputs={openingCash:rupiah(Number(current.opening_cash)),received,refunded,cashIn:movement.in,cashOut:movement.out};
  const expected=expectedClosing(inputs);
  return {mode:attributed.length?'manual_qa':'simulation',inputs,expected,channels:await channelExpected(select,args,expected,t)};
}
async function snapshot(req,current,t){
  const [row]=await select('SELECT closing_expected FROM pos_shifts WHERE id=:shift AND merchant_id=:merchant FOR UPDATE',{...base(req),shift:current.id},t);
  return row.closing_expected;
}
async function latestDeclaration(req,current,t){
  const [row]=await select('SELECT revision,actual,actual_channels,actual_source,declared_at FROM pos_closing_declarations WHERE merchant_id=:merchant AND shift_id=:shift ORDER BY revision DESC LIMIT 1',{...base(req),shift:current.id},t);
  return row;
}
async function declare(req,current,actual,reason,t,actor=current.cashier_user_id){
  const frozen=await snapshot(req,current,t);
  const prior=await latestDeclaration(req,current,t);
  const cashOnly=req.body?.actual_cash!==undefined;
  const source=cashOnly?'cash_count_ledger_noncash':'manual_all';
  if(prior&&(prior.actual_source||'manual_all')!==source)throw fail(409);
  if(cashOnly){
   if(req.body.actual!==undefined||req.body.actual_channels!==undefined||!frozen)throw fail(422);
   actual=actualValues({...frozen.expected,cash:rupiah(req.body.actual_cash)});
  }
  const actualChannels=cashOnly?null:validateChannelActual(frozen?.channels,req.body?.actual_channels,actual);
  const revision=(prior?.revision||0)+1;
  if(prior&&!reason)throw fail(422);
  const [row]=await select('INSERT INTO pos_closing_declarations (id,merchant_id,shift_id,actor_id,revision,actual,actual_channels,actual_source,reason) VALUES (:id,:merchant,:shift,:declarer,:revision,CAST(:actual AS jsonb),CAST(:actualChannels AS jsonb),:source,:reason) RETURNING revision,actual,actual_channels,actual_source,declared_at',{...base(req),id:randomUUID(),shift:current.id,declarer:actor,revision,actual:JSON.stringify(actual),actualChannels:actualChannels?JSON.stringify(actualChannels):null,source,reason:reason||null},t);
  await audit(req,'closing.declared',{revision,declarer_id:actor,actual_source:source,reason:reason||null},t,current.id);
  return row;
}
function comparison(frozen,declaration,reasons,channelReasons){const cashOnly=declaration.actual_source==='cash_count_ledger_noncash';const channels=cashOnly?[]:compareChannels(frozen.channels,declaration.actual_channels,channelReasons);const result=reconcile(frozen.expected,declaration.actual,reasons);return {mode:frozen.mode,actual_source:declaration.actual_source||'manual_all',revision:declaration.revision,declared_at:declaration.declared_at,components:frozen.inputs,...result,channels,channel_ledger:cashOnly?(frozen.channels||[]):[],noncash_settlement_verified:false,canFinalize:result.canFinalize&&!channels.some(c=>c.missing_reason)};}
async function freeze(req,current,t){
  const [openPrint]=await select("SELECT id FROM pos_print_attempts WHERE merchant_id=:merchant AND shift_id=:shift AND status='started' LIMIT 1",{...base(req),shift:current.id},t);
  if(openPrint)throw fail(409);
  const [unresolvedGateway]=await select("SELECT q.id FROM pos_qris_attempts q JOIN pos_order_drafts o ON o.id=q.order_id AND o.merchant_id=q.merchant_id WHERE q.merchant_id=:merchant AND (q.shift_id=:shift OR o.service_shift_id=:shift) AND q.status NOT IN ('settled','released') LIMIT 1",{...base(req),shift:current.id},t);
  if(unresolvedGateway)throw fail(409);
  const [pending]=await select("SELECT id FROM pos_order_drafts WHERE merchant_id=:merchant AND service_shift_id=:shift AND status='pending' LIMIT 1",{...base(req),shift:current.id},t);
  if(pending)throw fail(409);
  const frozen=await snapshot(req,current,t);
  if(frozen)return frozen;
  const value=await computeClosing(req,current,t);
  await exec("UPDATE pos_shifts SET status='closing',closing_expected=CAST(:frozen AS jsonb),closing_started_at=now() WHERE merchant_id=:merchant AND id=:shift",{...base(req),shift:current.id,frozen:JSON.stringify(value)},t);
  return value;
}
const closingChannels=handle(async(req,res)=>{
 const result=await tx(req,async t=>{let current;
  if(req.params.shiftId){const [row]=await select(`SELECT ${shiftFields},opened_by FROM pos_shifts WHERE merchant_id=:merchant AND id=:shift AND status IN ${activeStatuses}`,{...base(req),shift:id(req.params.shiftId)},t);if(!row)throw fail(404);if(row.opened_by===req.user.id||row.cashier_user_id===req.user.id)throw fail(403);current=row;}
  else{current=await shift(req,t,await terminal(req,t));if(!['active','closing'].includes(current.status))throw fail(409);}
  const frozen=await snapshot(req,current,t);
  const rows=frozen?frozen.channels||[]:await channelExpected(select,{...base(req),shift:current.id},zero(),t);
  return {channels:rows.map(({key,method,provider,terminal_label})=>({key,method,provider,terminal_label}))};
 });res.sendSuccess(result,'Blind closing channel fields');
});
const beginClosing=handle(async(req,res)=>{
  const actual=req.body?.actual_cash!==undefined?null:actualValues(req.body?.actual);
  const result=await tx(req,async t=>{
    const current=await shift(req,t,await terminal(req,t));
    if(current.status!=='active')throw fail(409);
    if(req.body?.daily_close===true){
      if(req.body?.handover_open_orders===true)throw fail(422);
      await dailyClosing.initiate(req,current,t);
    }else if(req.body?.handover_open_orders===true)await handover.queueForClosing(req,current,t);
    const frozen=await freeze(req,current,t);
    const declaration=await declare(req,current,actual,null,t);
    return comparison(frozen,declaration);
  });
  // No expected amounts are returned until the first declaration commits.
  res.sendSuccess(result,'Closing declaration recorded',201);
});
const reviseClosing=handle(async(req,res)=>{
  const actual=req.body?.actual_cash!==undefined?null:actualValues(req.body?.actual),reason=clean(req.body?.reason,500);
  const result=await tx(req,async t=>{
    const current=await shift(req,t,await terminal(req,t));
    if(current.status!=='closing')throw fail(409);
    const frozen=await snapshot(req,current,t);
    if(!frozen||!await latestDeclaration(req,current,t))throw fail(409);
    return comparison(frozen,await declare(req,current,actual,reason,t));
  });
  res.sendSuccess(result,'Closing declaration revised');
});
const closingDetail=handle(async(req,res)=>{
  const result=await tx(req,async t=>{
    const current=await shift(req,t,await terminal(req,t));
    if(current.status!=='closing')throw fail(409);
    const frozen=await snapshot(req,current,t),declaration=await latestDeclaration(req,current,t);
    if(!frozen||!declaration)throw fail(409);
    return comparison(frozen,declaration);
  });
  res.sendSuccess(result,'Closing comparison');
});
async function finalize(req,current,frozen,declaration,reasons,t,status,recoveryReason=null){
  const summary=comparison(frozen,declaration,reasons,req.body?.channel_reasons);
  if(!summary.canFinalize)throw fail(422);
  const final={...summary,shift_id:current.id,business_date:current.business_date,finalized_by:req.user.id,recovery_reason:recoveryReason,handover:'not_integrated'};
  const [row]=await select(`UPDATE pos_shifts SET status=:status,closed_at=now(),closing_snapshot=CAST(:summary AS jsonb) WHERE merchant_id=:merchant AND id=:shift AND status IN ('closing','needs_review') RETURNING id,status,closed_at,closing_snapshot`,{...base(req),shift:current.id,status,summary:JSON.stringify(final)},t);
  if(!row)throw fail(409);
  await audit(req,status==='force_closed'?'shift.force_closed':'shift.closed',{revision:declaration.revision,recovery_reason:recoveryReason},t,current.id);
  return row;
}
const closeShift=handle(async(req,res)=>{
  const pin=req.body?.pin;
  if(!pinFormat(pin)||!Number.isSafeInteger(req.body?.revision))throw fail(422);
  const result=await tx(req,async t=>{
    const current=await shift(req,t,await terminal(req,t));
    if(current.status!=='closing')throw fail(409);
    const [cashier]=await select('SELECT pin_hash FROM pos_cashiers WHERE id=:cashier AND merchant_id=:merchant AND active=true',{...base(req),cashier:current.cashier_id},t);
    if(!cashier||!await verifyPin(req.merchantId,pin,cashier.pin_hash))throw fail(401);
    const frozen=await snapshot(req,current,t),declaration=await latestDeclaration(req,current,t);
    if(!frozen||!declaration||declaration.revision!==req.body.revision)throw fail(409);
    const closed=await finalize(req,current,frozen,declaration,req.body?.reasons,t,'closed');
    const daily=await dailyClosing.finishFromShift(req,current,t);
    return daily?{...closed,daily_closing:daily}:closed;
  });
  res.sendSuccess(result,'Shift closed');
});
// Manager approval is action-scoped: verify the independently authenticated manager's
// PIN in the same transaction, without issuing a reusable approval token.
const setManagerPin=handle(async(req,res)=>{
  const pin=req.body?.pin,password=req.body?.password;
  if(!pinFormat(pin)||typeof password!=='string'||password.length>128||!password)throw fail(422);
  const result=await tx(req,async t=>{
    const account=await user.findOne({where:{id:req.user.id,deletedAt:null},transaction:t,lock:t.LOCK.UPDATE});
    if(!account||!await bcrypt.compare(password,account.password))throw fail(401);
    const secret=await makeManagerPin(req.merchantId,req.user.id,pin);
    await exec('INSERT INTO pos_manager_pins (merchant_id,user_id,pin_hash) VALUES (:merchant,:actor,:hash) ON CONFLICT (merchant_id,user_id) DO UPDATE SET pin_hash=EXCLUDED.pin_hash,updated_at=now()',{...base(req),hash:secret.hash},t);
    await audit(req,'manager.pin_set',{},t);return {configured:true};
  });
  res.sendSuccess(result,'Manager approval PIN configured');
});
const recoverShift=handle(async(req,res)=>{
  const shiftId=id(req.params.id),reason=clean(req.body?.reason,500),pin=req.body?.manager_pin;
  if(!pinFormat(pin))throw fail(422);
  const cashOnly=req.body?.actual_cash!==undefined;
  const actual=cashOnly?null:req.body?.actual===undefined?null:actualValues(req.body.actual);
  const result=await tx(req,async t=>{
    const args={...base(req),shift:shiftId};
    const [current]=await select(`SELECT ${shiftFields},opened_by FROM pos_shifts WHERE merchant_id=:merchant AND id=:shift AND status IN ${activeStatuses} FOR UPDATE`,args,t);
    if(!current)throw fail(404);
    if(current.opened_by===req.user.id||current.cashier_user_id===req.user.id)throw fail(403);
    const [manager]=await select('SELECT pin_hash FROM pos_manager_pins WHERE merchant_id=:merchant AND user_id=:actor',args,t);
    if(!manager||!await verifyManagerPin(req.merchantId,req.user.id,pin,manager.pin_hash))throw fail(401);
    if(actual===null&&!cashOnly){
      await exec("UPDATE pos_shifts SET status='needs_review' WHERE merchant_id=:merchant AND id=:shift",args,t);
      await audit(req,'shift.recovery_review',{reason},t,current.id);
      return {id:current.id,status:'needs_review',reconciled:false};
    }
    const frozen=await freeze(req,current,t);
    // Preserve original cashier declaration. A manager declaration is a new revision.
    const declaration=await declare(req,current,actual,reason,t,req.user.id);
    return finalize(req,current,frozen,declaration,req.body?.reasons,t,'force_closed',reason);
  });
  res.sendSuccess(result,'Shift recovery recorded');
});
// A lost close response is resolved by reading the immutable final snapshot.
// The original authenticated session and its terminal must still be valid.
const closedSnapshot=handle(async(req,res)=>{
  const shiftId=id(req.params.id);
  const result=await tx(req,async t=>{
    const terminalId=await terminal(req,t);
    const [row]=await select("SELECT id,status,closed_at,closing_snapshot FROM pos_shifts WHERE merchant_id=:merchant AND id=:shift AND terminal_id=:terminal AND opened_by=:actor AND opened_session_id=:session AND status IN ('closed','force_closed') AND closing_snapshot IS NOT NULL",{...base(req),shift:shiftId,terminal:terminalId},t);
    if(!row)throw fail(404);
    return row;
  });
  res.sendSuccess(result,'Final closing snapshot');
});
// Recovery candidates expose metadata only, never a frozen expected balance.
// Self-recovery is excluded even in listing; writes recheck the same boundary.
const recoveryCandidates=handle(async(req,res)=>{
  const rows=await select(`SELECT s.id,s.status,s.business_date,s.opened_at,t.label AS terminal_label FROM pos_shifts s JOIN pos_terminals t ON t.id=s.terminal_id AND t.merchant_id=s.merchant_id WHERE s.merchant_id=:merchant AND s.status IN ${activeStatuses} AND s.opened_by<>:actor AND s.cashier_user_id<>:actor ORDER BY s.opened_at DESC,s.id LIMIT 100`,base(req));
  res.sendSuccess(rows,'Recovery candidates');
});
const cashierAccess=require('./posCashierAccessController')({tx,select,base,handle,audit,staffIsActive,terminal});
const sessionRecovery=require('./posSessionRecoveryController')({tx,select,exec,base,handle,id,clean,audit,terminal,staffIsActive});
const orderDrafts=require('./posOrderDraftController')({tx,terminal,shift,select,base,handle,id,clean,audit});
const refundOps=require('./posRefundController')({tx,select,base,handle,id,clean,audit,staffIsActive});
const qris=require('./posQrisController')({tx,terminal,shift,select,exec,base,handle,id,clean,audit});
const kitchenAccess=require('./posKitchenAccessController')({tx,select,base,handle,id,audit,staffIsActive,findManagedUser});
const kitchen=require('./posKitchenController')({tx,terminal,shift,select,base,handle,id,audit,assertKitchen:kitchenAccess.assertKitchen});
const printing=require('./posPrintController')({tx,terminal,shift,select,base,handle,id,clean,audit});
const handover=require('./posHandoverController')({tx,terminal,shift,select,base,handle,id,audit});
const dailyClosing=require('./posDailyClosingController')({tx,select,exec,base,handle,clean,audit});
const paymentChannels=require('./posPaymentChannelsController')({tx,select,base,handle,id,clean,audit,terminal});
const shiftPaymentReview=require('./posShiftPaymentReviewController')({tx,terminal,shift,select,base,handle});
const voidOps=require('./posVoidController')({tx,select,base,handle,id,clean,audit});
module.exports={sessionRecovery,cashierAccess,kitchenAccess,voidOps,shiftPaymentReview,closingChannels,paymentChannels,kitchen,dailyClosing,handover,printing,qris,refundOps,orderDrafts,closedSnapshot,recoveryCandidates,listTerminals,createTerminal,revokeTerminal,setPin,openShift,currentShift,cashMovement,beginClosing,reviseClosing,closingDetail,closeShift,setManagerPin,recoverShift};
