const { merchant, category, product, addon } = require('../models');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const categoryFields = ['id', 'name', 'image_path'];
const productFields = ['id', 'name', 'price', 'desc', 'image_path', 'category_id'];
const addonFields = ['id', 'name', 'type', 'price'];
async function publicMerchant(req, res, next) {
  try {
    const id = req.get('x-merchant-id');
    const allowed = (process.env.PUBLIC_MENU_MERCHANT_IDS || '').split(',').map(value => value.trim().toLowerCase());
    if (!UUID.test(id || '') || !allowed.includes(id.toLowerCase())) return next({ status: 404 });
    if (!await merchant.findOne({ where: { id, deletedAt: null }, attributes: ['id'] })) return next({ status: 404 });
    req.publicMerchantId = id;
    next();
  } catch (error) { next(error); }
}
function productQuery(merchantId) {
  return {
    attributes: productFields,
    where: { deletedAt: null },
    include: [
      { model: category, as: 'category', required: true, attributes: categoryFields, where: { merchant_id: merchantId, deletedAt: null } },
      { model: addon, as: 'addons', required: false, attributes: addonFields, where: { deletedAt: null } },
    ],
  };
}
async function categories(req, res, next) {
  try {
    const data = await category.findAll({ attributes: categoryFields, where: { merchant_id: req.publicMerchantId, deletedAt: null }, order: [['name', 'ASC']], limit: 200 });
    return res.sendSuccess(data, 'Menu categories fetched');
  } catch (error) { next(error); }
}
async function products(req, res, next) {
  try {
    const page = Number(req.query.page ?? 1), limit = Number(req.query.limit ?? 50);
    if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 100) return next({ status: 422 });
    const query = productQuery(req.publicMerchantId);
    const data = await product.findAll({ ...query, order: [['name', 'ASC'], ['id', 'ASC']], limit, offset: (page - 1) * limit });
    return res.sendSuccess(data, 'Menu products fetched');
  } catch (error) { next(error); }
}
async function detail(req, res, next) {
  try {
    if (!UUID.test(req.params.id || '')) return next({ status: 404 });
    const query = productQuery(req.publicMerchantId);
    const data = await product.findOne({ ...query, where: { ...query.where, id: req.params.id } });
    if (!data) return next({ status: 404 });
    return res.sendSuccess(data, 'Menu product fetched');
  } catch (error) { next(error); }
}
module.exports = { publicMerchant, categories, products, detail, productQuery };
