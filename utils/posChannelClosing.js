'use strict';
const {METHODS,rupiah}=require('./posFoundation');
const {fail}=require('./posSecurity');
async function channelExpected(select,args,expected,t){
 const channels=await select("SELECT id AS key,method,provider,terminal_label FROM pos_payment_channels WHERE merchant_id=:merchant ORDER BY method,provider,terminal_label,id LIMIT 201",args,t);
 if(channels.length>200)throw fail(409);
 if(!channels.length)return [];
 const totals=await select(`SELECT channel_id,method,SUM(amount)::text AS total FROM (
 SELECT channel_id,method,amount FROM pos_payments WHERE merchant_id=:merchant AND shift_id=:shift AND channel_id IS NOT NULL
 UNION ALL SELECT p.channel_id,r.method,-r.amount FROM pos_refunds r JOIN pos_payments p ON p.id=r.payment_id AND p.merchant_id=r.merchant_id WHERE r.merchant_id=:merchant AND r.shift_id=:shift AND p.channel_id IS NOT NULL
 ) movements GROUP BY channel_id,method`,args,t);
 const rows=channels.map(c=>({...c,expected:rupiah(Number(totals.find(x=>x.channel_id===c.key&&x.method===c.method)?.total||0),true)}));
 for(const method of METHODS.filter(m=>m!=='cash'))rows.push({key:'unclassified-'+method,method,provider:'Tanpa terminal',terminal_label:'Legacy / sandbox',expected:rupiah(expected[method]-rows.filter(c=>c.method===method).reduce((n,c)=>n+c.expected,0),true)});
 return rows;
}
function validateChannelActual(rows,input,actual){
 if(!rows?.length){if(input&&Object.keys(input).length)throw fail(422);return null;}
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==rows.length||rows.some(c=>!Object.hasOwn(input,c.key)))throw fail(422);
 const values=Object.fromEntries(rows.map(c=>[c.key,rupiah(input[c.key],true)]));
 for(const method of METHODS.filter(m=>m!=='cash'))if(rows.filter(c=>c.method===method).reduce((n,c)=>n+values[c.key],0)!==actual[method])throw fail(422);
 return values;
}
function compareChannels(rows,actual,reasons={}){
 if(!rows?.length)return [];
 return rows.map(c=>{const difference=rupiah(actual[c.key]-c.expected,true),reason=typeof reasons?.[c.key]==='string'?reasons[c.key].trim():'';return {...c,actual:actual[c.key],difference,reason:difference?reason:'',missing_reason:!!difference&&(!reason||reason.length>500)};});
}
module.exports={channelExpected,validateChannelActual,compareChannels};
