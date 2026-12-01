const { user, auth_session, sequelize } = require('../models');
const { Op } = require('sequelize');
const { createHmac, timingSafeEqual } = require('crypto');
const { getCurrentDay, checkRangeTime } = require('./date');
const { SESSION_SECONDS } = require('./authToken');
const MERCHANT_ATTRIBUTES = ['id', 'merchant_name', 'logo', 'address', 'phone', 'merchant_type', 'createdAt'];
const sessionInclude = () => [
  { association: 'roles', attributes: ['role_name'], through: { attributes: [] } },
  { association: 'merchants', attributes: MERCHANT_ATTRIBUTES, where: { deletedAt: null }, required: false, through: { attributes: [] } },
  { association: 'shifts', attributes: ['start_time', 'end_time', 'day', 'merchant_id'], where: { deletedAt: null }, required: false, through: { attributes: [] } },
  { association: 'subscribe_exists', attributes: ['id', 'subscribe_id', 'end_date', 'transaction_status', 'order_id', 'merchant_limit_snapshot'], through: { attributes: [] }, include: [{ association: 'subscribe', attributes: ['merchant_limit'] }] },
];
const sortMerchantsNewestFirst = (merchants = []) => merchants.map(m => typeof m.toJSON === 'function' ? m.toJSON() : m)
  .sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt) || String(a.id).localeCompare(String(b.id)))
  .map(({ createdAt, ...rest }) => rest);
const findActiveUserSession = (id) => user.findOne({ where: { id, deletedAt: null }, include: sessionInclude() });
const fingerprint = (passwordHash) => createHmac('sha256', process.env.JWT_REFRESH_SECRET).update(String(passwordHash)).digest('hex');
const unauthorized = () => Object.assign(new Error('Session expired'), { status: 401 });
function sessionScope(account, now = new Date()) {
  if (!account?.roles?.length || account.roles.length !== 1) throw unauthorized();
  const role = account.roles[0].role_name;
  if (!['Super Admin', 'Admin', 'Owner', 'Head Manager', 'Warehouse Manager', 'Warehouse Staff', 'Store Manager', 'Store Staff'].includes(role)) throw unauthorized();
  let merchants = sortMerchantsNewestFirst((account.merchants || []).filter(m => !m.deletedAt));
  if (['Super Admin', 'Admin'].includes(role)) {
    merchants = []; // Platform roles do not inherit tenant access.
  } else {
    // An expired or unpaid plan cannot authorize tenant operations. Owners may
    // still access their profile and subscription-renewal endpoints.
    const plans = (account.subscribe_exists || []).filter(s => new Date(s.end_date) > now && ['trial','settlement','capture'].includes(s.transaction_status));
    const limit = Math.max(0, ...plans.map(s => Number(s.merchant_limit_snapshot ?? s.subscribe?.merchant_limit) || 0));
    merchants = merchants.slice(0, limit);
  }
  let shifts = (account.shifts || []).map(s => typeof s.toJSON === 'function' ? s.toJSON() : s).filter(s => !s.deletedAt && merchants.some(m => m.id === s.merchant_id));
  if (role === 'Store Staff') {
    shifts = shifts.filter(s => s.day === getCurrentDay(now) && checkRangeTime(s.start_time, s.end_time, now));
    merchants = merchants.filter(m => shifts.some(s => s.merchant_id === m.id));
    if (!merchants.length) throw Object.assign(new Error('Outside assigned shift'), { status: 403 });
  }
  return { role, merchant: merchants, shifts };
}
async function createSession(account) {
  const scope = sessionScope(account);
  const session = await sequelize.transaction(async transaction => {
    const locked = await user.findOne({ where: { id: account.id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
    if (!locked || locked.password !== account.password) throw unauthorized();
    await auth_session.destroy({ where: { user_id: account.id, expires_at: { [Op.lte]: new Date() } }, transaction });
    return auth_session.create({ user_id: account.id, password_fingerprint: fingerprint(locked.password), expires_at: new Date(Date.now() + SESSION_SECONDS * 1000) }, { transaction });
  });
  return { session, scope };
}
async function restoreSession(decoded) {
  const session = await auth_session.findOne({ where: { id: decoded.sid, user_id: decoded.data.id, expires_at: { [Op.gt]: new Date() } } });
  if (!session) throw unauthorized();
  const account = await findActiveUserSession(decoded.data.id);
  if (!account || !account.password) throw unauthorized();
  const a = Buffer.from(session.password_fingerprint, 'hex'), b = Buffer.from(fingerprint(account.password), 'hex');
  if (a.length !== b.length || !timingSafeEqual(a,b)) throw unauthorized();
  return { account, scope: sessionScope(account) };
}
const revokeSession = (sid, userId) => auth_session.destroy({ where: { id: sid, user_id: userId } });
module.exports = { sessionInclude, findActiveUserSession, sortMerchantsNewestFirst, sessionScope, createSession, restoreSession, revokeSession };
