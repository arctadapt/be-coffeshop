const { param } = require('express-validator');
const { text, uuid, photo } = require('./masterDataValidation');
module.exports = {
  categoryCreateValidation: [uuid('merchant_id'), text('name'), photo(true)],
  categoryUpdateValidation: [uuid('merchant_id', true), text('name', true), photo()],
  deleteCategoryValidation: [param('id').isUUID()],
};
