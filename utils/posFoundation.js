'use strict';
const METHODS = Object.freeze(['cash','qris','debit','credit','transfer']);
const MAX = 2147483647;
function invalid(message) { return Object.assign(new Error(message), {status:422}); }
function rupiah(value, signed = false) {
  if (!Number.isSafeInteger(value) || value > MAX || value < (signed ? -MAX : 0)) throw invalid('Invalid IDR amount');
  return value;
}
function pinFormat(value) { return typeof value === 'string' && /^[0-9]{6}$/.test(value); }
function businessDate(at, timezone = 'Asia/Jakarta', cutoff = '00:00') {
  if (!(at instanceof Date) || !Number.isFinite(at.getTime()) || typeof timezone !== 'string' || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(cutoff)) throw invalid('Invalid business date configuration');
  let parts;
  try {
    parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone:timezone, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23' }).formatToParts(at).map(p=>[p.type,p.value]));
  } catch { throw invalid('Invalid timezone'); }
  const date = new Date(Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day)));
  if (parts.hour+':'+parts.minute < cutoff) date.setUTCDate(date.getUTCDate()-1);
  return date.toISOString().slice(0,10);
}
function amounts(value, actual = false) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== METHODS.length || METHODS.some(method=>!Object.hasOwn(value,method))) throw invalid('All payment methods are required');
  return Object.fromEntries(METHODS.map(method=>[method,rupiah(value[method],actual && method!=='cash')]));
}
// Inputs must originate from the server-side settled payment and cash movement ledgers.
// Online self-service is excluded by the caller, never assigned to a cashier shift.
function expectedClosing({openingCash,received,refunded,cashIn,cashOut}) {
  const r=amounts(received), f=amounts(refunded);
  const result=Object.fromEntries(METHODS.map(method=>[method,r[method]-f[method]]));
  result.cash += rupiah(openingCash)+rupiah(cashIn)-rupiah(cashOut);
  for (const method of METHODS) rupiah(result[method],true);
  return result;
}
function reconcile(expected,actual,reasons={}) {
  const e=amounts({...expected,cash:0},true);
  // Expected cash may be negative if the underlying ledger needs investigation.
  e.cash=rupiah(expected.cash,true);
  const a=amounts(actual,true);
  const differences=Object.fromEntries(METHODS.map(method=>[method,rupiah(a[method]-e[method],true)]));
  const requiredReasons=METHODS.filter(method=>differences[method]!==0);
  const validReasons=Object.fromEntries(requiredReasons.map(method=>[method,typeof reasons?.[method]==='string'?reasons[method].trim():'']));
  const missingReasons=requiredReasons.filter(method=>!validReasons[method]||validReasons[method].length>500);
  return {expected:e,actual:a,differences,reasons:validReasons,missingReasons,canFinalize:missingReasons.length===0};
}
function canStartCheckout(status, activeShiftCount) {
  return status==='open' && Number.isSafeInteger(activeShiftCount) && activeShiftCount>0;
}
module.exports={METHODS,rupiah,pinFormat,businessDate,expectedClosing,reconcile,canStartCheckout};
