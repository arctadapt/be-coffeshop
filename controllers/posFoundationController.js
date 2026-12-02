'use strict';
const {randomUUID}=require('node:crypto');
const {QueryTypes}=require('sequelize');
const {sequelize}=require('../models');
const {findManagedUser,assertMerchant}=require('../utils/tenantScope');
const {businessDate,rupiah,pinFormat}=require('../utils/posFoundation');
const {fail,makePin,verifyPin,pinLookup,newTerminalCredential,verifyTerminal}=require('../utils/posSecurity');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=value=>{if(typeof value!=='string'||!uuid.test(value))throw fail(422);return value;};
const clean=(value,max)=>{if(typeof value!=='string'||!value.trim()||value.trim().length>max||/[\x00-\x1f\x7f]/.test(value))throw fail(422);return value.trim();};
const select=(sql,replacements,transaction)=>sequelize.query(sql,{replacements,transaction,type:QueryTypes.SELECT,logging:false});
const exec=(sql,replacements,transaction)=>sequelize.query(sql,{replacements,transaction,logging:false});
const tx=async(req,fn)=>sequelize.transaction(async t=>{
  assertMerchant(req.user,req.merchantId);
  const [merchant]=await select('SELECT id FROM merchants WHERE id=:merchant AND "deletedAt" IS NULL FOR UPDATE',{merchant:req.merchantId},t);
  if(!merchant)throw fail(404);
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
    if(!cashier||!await verifyPin(req.merchantId,pin,cashier.pin_hash))throw fail(401);
    await staffIsActive(req,cashier.user_id,t);
    const [busy]=await select(`SELECT id FROM pos_shifts WHERE (terminal_id=:terminal OR cashier_user_id=:user) AND status IN ${activeStatuses}`,{...args,user:cashier.user_id},t);
    if(busy)throw fail(409);
    await exec('INSERT INTO pos_branch_settings (merchant_id) VALUES (:merchant) ON CONFLICT DO NOTHING',args,t);
    const [settings]=await select('SELECT timezone,to_char(business_day_cutoff,\'HH24:MI\') AS cutoff,operating_status FROM pos_branch_settings WHERE merchant_id=:merchant FOR UPDATE',args,t);
    if(settings.operating_status==='closing')throw fail(409);
    const [item]=await select('INSERT INTO pos_shifts (id,merchant_id,terminal_id,cashier_id,cashier_user_id,opened_by,opened_session_id,business_date,opening_cash) VALUES (:id,:merchant,:terminal,:cashier,:user,:actor,:session,:day,:opening) ON CONFLICT DO NOTHING RETURNING '+shiftFields,{...args,id:randomUUID(),cashier:cashier.id,user:cashier.user_id,day:businessDate(new Date(),settings.timezone,settings.cutoff),opening},t);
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
module.exports={listTerminals,createTerminal,revokeTerminal,setPin,openShift,currentShift,cashMovement};
