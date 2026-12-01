const { Op } = require('sequelize');
const db = require('../models');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const staffRoles = ['Head Manager', 'Warehouse Manager', 'Warehouse Staff', 'Store Manager', 'Store Staff'];
const merchantIds = (account) => (account?.merchant || []).map(({ id }) => id);
const hasMerchant = (account, id) => typeof id === 'string' && merchantIds(account).includes(id);
const denied = () => Object.assign(new Error('Resource not found or access denied'), { status: 404 });
const invalidId = () => Object.assign(new Error('Invalid resource ID'), { status: 400 });
const activeMerchantWhere = (account) => ({ merchant_id: { [Op.in]: merchantIds(account) }, deletedAt: null });

function assertMerchant(account, id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw invalidId();
  if (!hasMerchant(account, id)) throw denied();
}

// Explicit ownership paths. Do not infer ownership from a request header alone.
const parents = {
  product: ['category', 'category_id'],
  addon: ['product', 'product_id'],
  raw_material_store: ['master_raw_material', 'master_raw_material_id'],
  raw_material_warehouse: ['master_raw_material', 'master_raw_material_id'],
  shift_schedule: ['master_shift', 'shift_id'],
};
const direct = new Set(['category', 'discount', 'tax', 'master_shift', 'master_raw_material', 'transaction', 'purchase_merchant', 'purchase_warehouse']);

async function findOwned(account, modelName, id, { merchantId, transaction } = {}) {
  if (typeof id !== 'string' || !UUID.test(id)) throw invalidId();
  const model = db[modelName];
  if (!model || !(modelName === 'merchant' || direct.has(modelName) || parents[modelName])) throw new Error('Unknown tenant resource');
  const where = { id };
  if (model.rawAttributes.deletedAt) where.deletedAt = null;
  if (direct.has(modelName)) where.merchant_id = { [Op.in]: merchantIds(account) };
  if (modelName === 'merchant') assertMerchant(account, id);
  const record = await model.findOne({ where, transaction });
  if (!record) throw denied();
  if (parents[modelName]) {
    const [parent, field] = parents[modelName];
    await findOwned(account, parent, record[field], { merchantId, transaction });
  } else {
    const owner = modelName === 'merchant' ? record.id : record.merchant_id;
    if (merchantId && owner !== merchantId) throw denied();
  }
  return record;
}

// Account-wide changes must not affect staff linked to another tenant or a global role.
async function findManagedUser(account, id, { merchantId, transaction } = {}) {
  if (typeof id !== 'string' || !UUID.test(id)) throw invalidId();
  const target = await db.user.findOne({
    where: { id, deletedAt: null },
    include: [{ association: 'roles', through: { attributes: [] } }, { association: 'merchants', through: { attributes: [] } }],
    transaction,
  });
  const memberships = (target?.merchants || []).filter(m => !m.deletedAt);
  if (!target || target.roles?.length !== 1 || !staffRoles.includes(target.roles[0].role_name) ||
      !memberships.length || !memberships.every(m => hasMerchant(account, m.id)) ||
      (merchantId && !memberships.some(m => m.id === merchantId))) throw denied();
  return target;
}

module.exports = { merchantIds, hasMerchant, assertMerchant, findOwned, findManagedUser, activeMerchantWhere, staffRoles, denied };
