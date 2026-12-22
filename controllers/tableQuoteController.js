const { Op, QueryTypes, Transaction } = require('sequelize');
const db = require('../models');
const { normalize, calculate } = require('../utils/tableQuotePricing');
const { denied } = require('../utils/tenantScope');
const gateway = require('../utils/customerQrisSandbox');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function priceTable(token, merchant, items, transaction) {
      if (!UUID.test(token)) throw denied();
      const tables = await db.sequelize.query('SELECT t.id, t.label FROM dining_tables t JOIN merchants m ON m.id = t.merchant_id WHERE t.qr_token = :token AND t.merchant_id = :merchant AND t.active = true AND m."deletedAt" IS NULL', { replacements: { token, merchant }, type: QueryTypes.SELECT, transaction });
      if (!tables.length) throw denied();
      const products = await db.product.findAll({ where: { id: { [Op.in]: [...new Set(items.map(i => i.id))] }, deletedAt: null }, attributes: ['id','name','price'], include: [{model: db.category, as: 'category', required: true, attributes: [], where: { merchant_id: merchant, deletedAt: null }}, {model: db.addon, as: 'addons', required: false, attributes: ['id','name','type','price'], where: { deletedAt: null }}], transaction });
      const taxes = await db.tax.findAll({ where: { merchant_id: merchant, is_active: true, deletedAt: null }, attributes: ['id','name','percentage'], order: [['id','ASC']], transaction });
      return { table_id: tables[0].id, table_label: tables[0].label, currency: 'IDR', ...calculate(items, products, taxes) };
}
async function quote(req, res, next) {
  try {
    const items = normalize(req.body?.lines);
    const merchant = req.publicMerchantId;
    const data = await db.sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ }, transaction => priceTable(req.params.token, merchant, items, transaction));
    delete data.table_id;
    res.set('Cache-Control', 'no-store');
    return res.sendSuccess({...data, payment_available: gateway.available(merchant), quoted_at: new Date().toISOString()}, 'Table checkout quote');
  } catch (error) { next(error); }
}
module.exports = { quote, priceTable };
