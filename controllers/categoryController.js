const { category, product } = require('../models');
const { findOwned } = require('../utils/tenantScope');
const { assertUnique } = require('../utils/masterDataQuery');
const { withMasterImage } = require('../utils/masterImage');
const { conflict } = require('../utils/masterData');

const self = {};
self.getAll = async (req, res, next) => {
  try {
    const categories = await category.findAll({ where: { merchant_id: req.merchantId, deletedAt: null }, order: [['createdAt', 'DESC']] });
    return res.sendSuccess(categories, 'Categories fetched successfully');
  } catch (error) { next(error); }
};
self.create = async (req, res, next) => {
  try {
    const { merchant_id, name } = req.body;
    const unique_id = `${merchant_id}|${name}`;
    await assertUnique(category, { unique_id });
    const result = await withMasterImage(req, null, image_path => category.create({ merchant_id, name, unique_id, image_path }));
    return res.sendSuccess(result, 'Category created successfully');
  } catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'category', req.params.id);
    const name = req.body.name ?? data.name;
    const unique_id = `${data.merchant_id}|${name}`;
    await assertUnique(category, { unique_id }, data.id);
    const result = await withMasterImage(req, data.image_path, image_path => data.update({ name, unique_id, image_path }));
    return res.sendSuccess(result, 'Category updated successfully');
  } catch (error) { next(error); }
};
self.destroy = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'category', req.params.id);
    if (await product.findOne({ where: { category_id: data.id, deletedAt: null } })) throw conflict('Category still contains active products');
    await data.update({ deletedAt: new Date() });
    return res.sendSuccess(data, 'Category deleted successfully');
  } catch (error) { next(error); }
};
module.exports = self;
