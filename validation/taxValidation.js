const { field, text, percentage, uuid } = require('./masterDataValidation');
const taxFields = optional => [uuid('merchant_id', optional), text('name', optional), percentage(optional), text('desc', true, 4000, 0)];
module.exports = {
  taxCreateValidation: taxFields(false),
  updateTaxValidation: [...taxFields(true), field('is_active', true).isBoolean().bail().toBoolean()],
};
