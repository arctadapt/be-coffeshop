const { user, role, auth_session } = require('../models');
const { Op } = require('sequelize');
const { sessionInclude, sessionScope } = require('./authSession');
const { findManagedUser, staffRoles, denied } = require('./tenantScope');
const { invalid } = require('./masterData');

const userAttributes = ['id', 'firstName', 'lastName', 'email', 'userName'];
const merchantAttributes = ['id', 'merchant_name', 'logo', 'address', 'phone', 'merchant_type'];
const staffRoleInclude = () => ({ association: 'roles', required: true, where: { role_name: { [Op.in]: staffRoles } }, through: { attributes: [] }, attributes: ['role_name'] });
const merchantInclude = ids => ({ association: 'merchants', required: true, where: { id: { [Op.in]: ids }, deletedAt: null }, through: { attributes: [] }, attributes: merchantAttributes });
const detailsInclude = () => ({ association: 'details', attributes: ['image_path'] });

function pagination(query = {}) {
  const integer = (value, fallback, max) => {
    if (value === undefined) return fallback;
    if (!/^\d+$/.test(String(value)) || Array.isArray(value)) throw invalid('Invalid pagination');
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 1 || n > max) throw invalid('Invalid pagination');
    return n;
  };
  const page = integer(query.page, 1, 100000);
  const limit = integer(query.limit, 10, 100);
  return { limit, offset: (page - 1) * limit };
}

// Serialize management changes by owner, then re-read actual role and plan scope.
async function lockOwner(account, transaction) {
  const locked = await user.findOne({ where: { id: account.id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
  if (!locked) throw denied();
  const current = await user.findOne({ where: { id: account.id, deletedAt: null }, include: sessionInclude(), transaction });
  if (!current) throw denied();
  const scope = sessionScope(current);
  if (scope.role !== 'Owner' || !scope.merchant.length) throw denied();
  return { ...scope, id: current.id, account: current };
}

async function lockManagedUser(owner, id, transaction) {
  // Check scope before attempting to lock an arbitrary supplied ID.
  await findManagedUser(owner, id, { transaction });
  const locked = await user.findOne({ where: { id, deletedAt: null }, transaction, lock: transaction.LOCK.UPDATE });
  if (!locked) throw denied();
  return findManagedUser(owner, id, { transaction });
}

async function requireStaffRole(id, transaction) {
  const record = await role.findOne({ where: { id, role_name: { [Op.in]: staffRoles } }, transaction });
  if (!record) throw invalid('Invalid staff role');
  return record;
}

async function staffView(id, ids, transaction, { details = false, shifts = false } = {}) {
  return user.findOne({ where: { id, deletedAt: null }, attributes: userAttributes,
    include: [staffRoleInclude(), merchantInclude(ids), ...(details ? [detailsInclude()] : []), ...(shifts ? [{ association: 'shifts', required: false, where: { merchant_id: { [Op.in]: ids }, deletedAt: null }, through: { attributes: [] }, attributes: ['id', 'shift_name', 'start_time', 'end_time', 'day'] }] : [])], transaction });
}

function activePaidLimit(plans, now = new Date()) {
  return Math.max(0, ...(plans || []).filter(plan =>
    plan.order_id !== 'TRIAL' && ['settlement', 'capture'].includes(plan.transaction_status) &&
    new Date(plan.end_date) > now && Number.isSafeInteger(Number(plan.merchant_limit_snapshot ?? plan.subscribe?.merchant_limit)))
    .map(plan => Math.max(0, Number(plan.subscribe.merchant_limit))));
}

const revokeUserSessions = (id, transaction) => auth_session.destroy({ where: { user_id: id }, transaction });
module.exports = { userAttributes, merchantAttributes, staffRoleInclude, merchantInclude, detailsInclude, pagination, lockOwner, lockManagedUser, requireStaffRole, staffView, activePaidLimit, revokeUserSessions };
