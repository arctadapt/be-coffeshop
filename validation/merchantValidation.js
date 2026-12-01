const { body } = require('express-validator');
const { merchant } = require('../models');
const { Op } = require('sequelize');
const { field, text } = require('./masterDataValidation');
const validatePhoto = require('./validateFoto');

const name = optional => text('merchant_name', optional, 50).bail().custom(async (value, { req }) => {
  const where = { merchant_name: value, ...(optional ? { id: { [Op.ne]: req.params.id } } : {}) };
  if (await merchant.findOne({ where, attributes: ['id'] })) throw new Error('Merchant name already exists');
  return true;
});
const phone = optional => field('phone', optional).isString().bail().trim().matches(/^\+?\d{10,15}$/).isLength({ min: 10, max: 15 });
const logo = required => body('logo').custom((value, context) => {
  if (!required && !context.req.file) return true;
  return validatePhoto(value, context);
});
module.exports = {
  storeMerchantValidation: [name(false), text('address', false, 200), phone(false), logo(true)],
  updateMerchantValidation: [name(true), text('address', true, 200), phone(true), logo(false)],
};
