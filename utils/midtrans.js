const crypto = require('node:crypto');
const { integrationEnabled } = require('./integrationAvailability');
const { midtransConfig } = require('../config/midtrans');
const orderPattern = /^[A-Za-z0-9_-]{1,50}$/;
const gatewayError = () => Object.assign(new Error('Payment gateway unavailable'), { status: 503 });
function isValidSignature(notification = {}, env = process.env) {
  if (!integrationEnabled('midtrans', env)) return false;
  const { order_id, status_code, gross_amount, signature_key } = notification || {};
  if (!env.MIDTRANS_SERVER_KEY || typeof order_id !== 'string' || !orderPattern.test(order_id) ||
      !['string', 'number'].includes(typeof status_code) || !/^\d{3}$/.test(String(status_code)) ||
      !['string', 'number'].includes(typeof gross_amount) || !/^\d+(?:\.\d{1,2})?$/.test(String(gross_amount)) ||
      typeof signature_key !== 'string' || !/^[a-f0-9]{128}$/i.test(signature_key)) return false;
  const expected = crypto.createHash('sha512').update(`${order_id}${status_code}${gross_amount}${env.MIDTRANS_SERVER_KEY}`).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature_key, 'hex'));
}
async function request(path, { method = 'GET', payload, snap = false, fetcher = globalThis.fetch, env = process.env } = {}) {
  const config = midtransConfig(env);
  try {
    const response = await fetcher(`${snap ? config.snapOrigin : config.apiOrigin}${path}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Basic ${Buffer.from(`${config.serverKey}:`).toString('base64')}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    if (!response.ok) throw gatewayError();
    const result = await response.json();
    if (!result || typeof result !== 'object') throw gatewayError();
    return result;
  } catch { throw gatewayError(); }
}
async function createTransaction(payload, options = {}) {
  const data = await request('/snap/v1/transactions', { ...options, snap: true, method: 'POST', payload });
  if (typeof data.token !== 'string' || !data.token || typeof data.redirect_url !== 'string') throw gatewayError();
  let url;
  try { url = new URL(data.redirect_url); } catch { throw gatewayError(); }
  if (url.origin !== midtransConfig(options.env).snapOrigin || url.username || url.password) throw gatewayError();
  return data;
}
function getTransactionStatus(orderId, options = {}) {
  if (typeof orderId !== 'string' || !orderPattern.test(orderId)) throw Object.assign(new Error('Invalid order'), { status: 422 });
  return request(`/v2/${encodeURIComponent(orderId)}/status`, options);
}
module.exports = { createTransaction, getTransactionStatus, isValidSignature };
