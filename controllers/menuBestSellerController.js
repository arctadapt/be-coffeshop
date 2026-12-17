'use strict';
const {createHash,timingSafeEqual}=require('node:crypto');
const {QueryTypes,Op}=require('sequelize');
const db=require('../models');
const {authenticateJWT,authorize}=require('../middleware/authMiddleware');
const tenant=require('../middleware/tenantMiddleware');
const menu=require('./menuController');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest=s=>createHash('sha256').update(s).digest();
const select=(sql,replacements,transaction)=>db.sequelize.query(sql,{replacements,transaction,type:QueryTypes.SELECT,logging:false});
const handle=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(e){next(e);}};
async function authorizeEditor(req,res,next){
 if(process.env.CUSTOMER_SANDBOX_PUBLIC_ONLY!=='true'){
  return authenticateJWT(req,res,err=>err?next(err):authorize(['Owner','Head Manager','Store Manager'])(req,res,e=>e?next(e):tenant.requireActiveTenant(req,res,e=>e?next(e):tenant.merchantHeader(req,res,next))));
 }
 const key=process.env.CUSTOMER_SANDBOX_MENU_ADMIN_KEY;
 const supplied=req.get('authorization')||'';
 if(typeof key!=='string'||key.length<32||supplied.length>300||!timingSafeEqual(digest(supplied),digest('Bearer '+key)))return next({status:403});
 if(process.env.CUSTOMER_QRIS_SANDBOX_ENABLED!=='true'||process.env.MIDTRANS_ENV!=='sandbox')return next({status:404});
 return menu.publicMerchant(req,res,err=>{if(err)return next(err);req.merchantId=req.publicMerchantId;next();});
}
const scopePattern=/^[a-f0-9]{32}$/;
const demoEnabled=()=>process.env.CUSTOMER_SANDBOX_PUBLIC_ONLY==='true'&&process.env.CUSTOMER_QRIS_SANDBOX_ENABLED==='true'&&process.env.MIDTRANS_ENV==='sandbox';
const list=handle(async(req,res)=>{
 const rows=await select('SELECT s.product_id FROM menu_best_sellers s JOIN products p ON p.id=s.product_id AND p."deletedAt" IS NULL JOIN categories c ON c.id=p.category_id AND c.merchant_id=s.merchant_id AND c."deletedAt" IS NULL WHERE s.merchant_id=:merchant ORDER BY s.position',{merchant:req.publicMerchantId});
 let ids=rows.map(r=>r.product_id);
 const scope=req.query.scope;
 if(scope!==undefined){
  if(!demoEnabled()||typeof scope!=='string'||!scopePattern.test(scope))throw {status:404};
  const [session]=await select("SELECT product_ids FROM customer_demo_best_sellers WHERE merchant_id=:merchant AND scope=:scope AND updated_at>now()-interval '30 days'",{merchant:req.publicMerchantId,scope});
  if(session)ids=session.product_ids;
 }
 if(!ids.length)return res.sendSuccess([],'Best sellers');
 const products=await db.product.findAll({...menu.productQuery(req.publicMerchantId),where:{deletedAt:null,id:{[Op.in]:ids}}});
 const byId=new Map(products.map(p=>[p.id,p]));
 return res.sendSuccess(ids.map(id=>byId.get(id)).filter(Boolean),'Best sellers');
});
const save=handle(async(req,res)=>{
 const merchant=req.merchantId,ids=req.body?.product_ids;
 if(!Array.isArray(ids)||ids.length>8||ids.some(x=>typeof x!=='string'||!uuid.test(x))||new Set(ids.map(x=>x.toLowerCase())).size!==ids.length)throw {status:422};
 const normalized=ids.map(x=>x.toLowerCase());
 await db.sequelize.transaction(async t=>{
  const [m]=await select('SELECT id FROM merchants WHERE id=:merchant AND "deletedAt" IS NULL FOR UPDATE',{merchant},t);
  if(!m)throw {status:404};
  if(normalized.length){
   const found=await select('SELECT p.id FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id IN (:ids) AND c.merchant_id=:merchant AND p."deletedAt" IS NULL AND c."deletedAt" IS NULL',{ids:normalized,merchant},t);
   if(found.length!==normalized.length)throw {status:422};
  }
  await db.sequelize.query('DELETE FROM menu_best_sellers WHERE merchant_id=:merchant',{replacements:{merchant},transaction:t,logging:false});
  for(let i=0;i<normalized.length;i++)await db.sequelize.query('INSERT INTO menu_best_sellers(merchant_id,product_id,position) VALUES(:merchant,:id,:position)',{replacements:{merchant,id:normalized[i],position:i+1},transaction:t,logging:false});
 });
 return res.sendSuccess({product_ids:normalized},'Best sellers updated');
});
const saveDemo=handle(async(req,res)=>{
 if(!demoEnabled())throw {status:404};
 const scope=req.params.scope, secret=(req.get('authorization')||'').replace(/^Bearer /,'');
 if(!scopePattern.test(scope)||!/^[a-f0-9]{64}$/.test(secret)||!timingSafeEqual(Buffer.from(scope),Buffer.from(createHash('sha256').update(secret).digest('hex').slice(0,32))))throw {status:403};
 const merchant=req.publicMerchantId,ids=req.body?.product_ids;
 if(!Array.isArray(ids)||ids.length>8||ids.some(x=>typeof x!=='string'||!uuid.test(x))||new Set(ids.map(x=>x.toLowerCase())).size!==ids.length)throw {status:422};
 const normalized=ids.map(x=>x.toLowerCase());
 await db.sequelize.transaction(async t=>{
  if(normalized.length){
   const found=await select('SELECT p.id FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id IN (:ids) AND c.merchant_id=:merchant AND p."deletedAt" IS NULL AND c."deletedAt" IS NULL',{ids:normalized,merchant},t);
   if(found.length!==normalized.length)throw {status:422};
  }
  await db.sequelize.query('INSERT INTO customer_demo_best_sellers(merchant_id,scope,product_ids) VALUES(:merchant,:scope,CAST(:ids AS jsonb)) ON CONFLICT(merchant_id,scope) DO UPDATE SET product_ids=EXCLUDED.product_ids,updated_at=now()',{replacements:{merchant,scope,ids:JSON.stringify(normalized)},transaction:t,logging:false});
 });
 return res.sendSuccess({product_ids:normalized},'Demo best sellers updated');
});
module.exports={list,save,authorizeEditor,saveDemo};
