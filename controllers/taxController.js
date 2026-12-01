const { tax } = require('../models');
const { findOwned } = require('../utils/tenantScope');
const { assertUnique } = require('../utils/masterDataQuery');
const { pickDefined } = require('../utils/masterData');
const fields = ['name', 'percentage', 'desc', 'is_active'];
const self = {};
self.getAll = async (req, res, next) => {
  try {
    const data = await tax.findAll({ where: { merchant_id: req.merchantId, deletedAt: null }, order: [['createdAt', 'DESC']] });
    return res.sendSuccess(data, 'Taxs fetched successfully');
  } catch (error) { next(error); }
};
self.create = async (req, res, next) => {
  try {
    const merchant_id = req.body.merchant_id;
    const values = pickDefined(req.body, fields);
    delete values.is_active;
    await assertUnique(tax, { merchant_id, name: values.name, deletedAt: null });
    const data = await tax.create({ ...values, merchant_id });
    return res.sendSuccess(data, 'Tax created successfully');
  } catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'tax', req.params.id);
    const values = pickDefined(req.body, fields);
    
    await assertUnique(tax, { merchant_id: data.merchant_id, name: values.name ?? data.name, deletedAt: null }, data.id);
    await data.update(values);
    return res.sendSuccess(data, 'Tax updated successfully');
  } catch (error) { next(error); }
};
self.destroy = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'tax', req.params.id);
    await data.update({ deletedAt: new Date() });
    return res.sendSuccess(data, 'Tax deleted successfully');
  } catch (error) { next(error); }
};
self.toggleStatus = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'tax', req.params.id);
    await data.update({ is_active: !data.is_active });
    return res.sendSuccess(data, `Tax status updated to ${data.is_active}`);
  } catch (error) { next(error); }
};
module.exports = self;
