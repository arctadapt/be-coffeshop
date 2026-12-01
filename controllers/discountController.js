const { discount } = require('../models');
const { findOwned } = require('../utils/tenantScope');
const { assertUnique } = require('../utils/masterDataQuery');
const { pickDefined, assertDateRange } = require('../utils/masterData');
const fields = ['name', 'percentage', 'desc', 'start_date', 'end_date'];
const self = {};
self.index = async (req, res, next) => {
  try {
    const data = await discount.findAll({ where: { merchant_id: req.merchantId, deletedAt: null }, order: [['createdAt', 'DESC']] });
    return res.sendSuccess(data, 'Discounts fetched successfully');
  } catch (error) { next(error); }
};
self.indexById = async (req, res, next) => {
  try { return res.sendSuccess(await findOwned(req.user, 'discount', req.params.id, { merchantId: req.merchantId }), 'Get discount successfully'); }
  catch (error) { next(error); }
};
self.create = async (req, res, next) => {
  try {
    const merchant_id = req.body.merchant_id;
    const values = pickDefined(req.body, fields);
    assertDateRange(values.start_date, values.end_date);
    await assertUnique(discount, { merchant_id, name: values.name, deletedAt: null });
    const data = await discount.create({ ...values, merchant_id, created_by: req.user.id });
    return res.sendSuccess(data, 'Discount created successfully');
  } catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'discount', req.params.id);
    const values = pickDefined(req.body, fields);
    assertDateRange(values.start_date ?? data.start_date, values.end_date ?? data.end_date);
    await assertUnique(discount, { merchant_id: data.merchant_id, name: values.name ?? data.name, deletedAt: null }, data.id);
    await data.update(values);
    return res.sendSuccess(data, 'Discount updated successfully');
  } catch (error) { next(error); }
};
self.delete = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'discount', req.params.id);
    await data.update({ deletedAt: new Date() });
    return res.sendSuccess(data, 'Discount deleted successfully');
  } catch (error) { next(error); }
};
module.exports = self;
