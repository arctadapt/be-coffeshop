const { product, category, addon } = require('../models');
const { Op } = require('sequelize');
const { activeMerchantWhere, findOwned } = require('../utils/tenantScope');
const { pickDefined } = require('../utils/masterData');
const fields = ['name', 'price', 'type'];
const self = {};
self.index = async (req, res, next) => {
  try {
    const owned = await product.findAll({ attributes: ['id'], where: { deletedAt: null }, include: [{ model: category, as: 'category', required: true, attributes: [], where: activeMerchantWhere(req.user) }] });
    const data = await addon.findAll({ where: { deletedAt: null, product_id: { [Op.in]: owned.map(p => p.id) } } });
    return res.sendSuccess(data, 'Get all product addons successfully');
  } catch (error) { next(error); }
};
self.indexById = async (req, res, next) => {
  try { return res.sendSuccess(await findOwned(req.user, 'addon', req.params.id), 'Get product addon successfully'); }
  catch (error) { next(error); }
};
self.create = async (req, res, next) => {
  try {
    const owner = await findOwned(req.user, 'product', req.body.product_id);
    const data = await addon.create({ ...pickDefined(req.body, fields), product_id: owner.id });
    return res.sendSuccess(data, 'Product addon created successfully');
  } catch (error) { next(error); }
};
self.update = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'addon', req.params.id);
    await data.update(pickDefined(req.body, fields));
    return res.sendSuccess(data, 'Product addon updated successfully');
  } catch (error) { next(error); }
};
self.destroy = async (req, res, next) => {
  try {
    const data = await findOwned(req.user, 'addon', req.params.id);
    await data.update({ deletedAt: new Date() });
    return res.sendSuccess(data, 'Product addon deleted successfully');
  } catch (error) { next(error); }
};
module.exports = self;
