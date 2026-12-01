const { user, role } = require('../models');
const { Op } = require('sequelize');
const { field, text, uuid, photo } = require('./masterDataValidation');
const { staffRoles } = require('../utils/tenantScope');

const unique = (key, chain, update) => chain.bail().custom(async (value, { req }) => {
  const where = { [key]: value, ...(update ? { id: { [Op.ne]: req.params.id } } : {}) };
  if (await user.findOne({ where, attributes: ['id'] })) throw new Error('Value already registered');
  return true;
});
const email = (optional, update = false) => unique('email', field('email', optional).isString().bail().trim().isLength({ max: 254 }).bail().isEmail(), update);
const userName = (optional, update = false) => unique('userName', text('userName', optional, 50, 2), update);
const password = optional => field('password', optional).isString().bail().isLength({ min: 6, max: 72 }).bail().custom(value => {
  if (/\s/.test(value) || Buffer.byteLength(value, 'utf8') > 72) throw new Error('Invalid password');
  return true;
});
const staffRole = optional => uuid('roleId', optional).bail().custom(async id => {
  if (!await role.findOne({ where: { id, role_name: { [Op.in]: staffRoles } }, attributes: ['id'] })) throw new Error('Invalid role');
  return true;
});
const profile = (optional, update = false) => [text('firstName', optional, 50), text('lastName', optional, 50), email(optional, update), userName(optional, update), password(optional)];
module.exports = {
  userStoreValidation: [...profile(false), staffRole(false), photo(true)],
  userUpdateValidation: [...profile(true, true), staffRole(true), photo(false)],
  userMerchantValidation: [uuid('userId'), uuid('merchantId')],
  createUserAdmin: profile(false),
};
