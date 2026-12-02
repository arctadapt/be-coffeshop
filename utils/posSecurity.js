'use strict';
const { createHash,createHmac,randomBytes,timingSafeEqual }=require('node:crypto');
const bcrypt=require('bcryptjs');
const {pinFormat}=require('./posFoundation');
function enabled(env=process.env) {
  // Explicitly limited to the disposable local integration environment in phase 01B.
  return env.POS_FOUNDATION_ENABLED==='true' && env.NODE_ENV==='test' &&
    !env.VERCEL && env.ALLOW_TEST_DATABASE_RESET==='yes' &&
    ['localhost','127.0.0.1','::1'].includes(env.DB_HOST) &&
    /^[a-z0-9_]+_test$/i.test(env.DB_NAME_TEST||'') &&
    env.DB_NAME_TEST!==env.DB_NAME &&
    typeof env.POS_PIN_PEPPER==='string' && env.POS_PIN_PEPPER.length>=32;
}
function fail(status) {return Object.assign(new Error('POS request rejected'),{status});}
function pinLookup(merchant,pin,pepper=process.env.POS_PIN_PEPPER) {
  if(!pinFormat(pin)) throw fail(422);
  if(typeof pepper!=='string'||pepper.length<32) throw fail(503);
  return createHmac('sha256',pepper).update('pos-pin-v1:'+merchant+':'+pin).digest('hex');
}
async function makePin(merchant,pin) {
  const lookup=pinLookup(merchant,pin);
  return {lookup,hash:await bcrypt.hash(lookup,12)};
}
async function verifyPin(merchant,pin,hash) {return bcrypt.compare(pinLookup(merchant,pin),hash);}
function terminalDigest(token) {
  if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)) throw fail(401);
  return createHash('sha256').update(token).digest('hex');
}
function newTerminalCredential() {const token=randomBytes(32).toString('hex');return {token,hash:terminalDigest(token)};}
function verifyTerminal(token,hash) {
  if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash)) return false;
  try{return timingSafeEqual(Buffer.from(terminalDigest(token),'hex'),Buffer.from(hash,'hex'));}catch{return false;}
}
const managerScope=(merchant,user)=>'manager:'+merchant+':'+user;
const makeManagerPin=(merchant,user,pin)=>makePin(managerScope(merchant,user),pin);
const verifyManagerPin=(merchant,user,pin,hash)=>verifyPin(managerScope(merchant,user),pin,hash);
module.exports={enabled,fail,pinLookup,makePin,verifyPin,newTerminalCredential,verifyTerminal,makeManagerPin,verifyManagerPin};
