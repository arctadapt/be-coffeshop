const { product, addon, category } = require('../models');
const { findOwned } = require('../utils/tenantScope');
const { assertUnique } = require('../utils/masterDataQuery');
const { pickDefined } = require('../utils/masterData');
const { withMasterImage } = require('../utils/masterImage');
const fields = ['name', 'price', 'desc', 'recipe', 'category_id'];
const self = {};
const categoryJoin = merchant_id => ({ model: category, as: 'category', required: true, where: { merchant_id, deletedAt: null } });
const includes = merchantId => [categoryJoin(merchantId), { model: addon, as: 'addons', where: { deletedAt: null }, required: false }];
async function checkName(name, merchantId, id) {
  await assertUnique(product, { name, deletedAt: null }, id, { include: [categoryJoin(merchantId)] });
}
self.create = async (req, res, next) => {
  try {
    const owner = await findOwned(req.user, 'category', req.body.category_id);
    await checkName(req.body.name, owner.merchant_id);
    const data = await withMasterImage(req, null, image_path => product.create({ ...pickDefined(req.body, fields), image_path }));
    return res.sendSuccess(data, 'Product created successfully');
  } catch (error) { next(error); }
};
self.getDetail = async (req, res, next) => {
  try {
    const data = await product.findOne({ where: { id: req.params.id, deletedAt: null }, include: includes(req.merchantId) });
    if (!data) return next({ status: 404, message: 'Product not found' });
    return res.sendSuccess(data, 'Products fetched successfully');
  } catch (error) { next(error); }
};
self.getAll = async (req, res, next) => {
  try {
    const data = await product.findAll({ where: { deletedAt: null }, include: includes(req.merchantId), order: [['createdAt', 'DESC']] });
    return res.sendSuccess(data, 'Products fetched successfully');
  } catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'product', req.params.id);
    const owner = await findOwned(req.user, 'category', data.category_id);
    const values = pickDefined(req.body, fields);
    if (values.category_id !== undefined) await findOwned(req.user, 'category', values.category_id, { merchantId: owner.merchant_id });
    await checkName(values.name ?? data.name, owner.merchant_id, data.id);
    const result = await withMasterImage(req, data.image_path, image_path => data.update({ ...values, image_path }));
    return res.sendSuccess(result, 'Product updated successfully');
  } catch (error) { next(error); }
};
self.destroy = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'product', req.params.id);
    await data.update({ deletedAt: new Date() });
    return res.sendSuccess(data, 'Product deleted successfully');
  } catch (error) { next(error); }
};
module.exports = self;
