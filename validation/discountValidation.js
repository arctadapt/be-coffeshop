const { field, text, percentage, uuid } = require('./masterDataValidation');
const discountFields = optional => [uuid('merchant_id', optional), text('name', optional), percentage(optional), text('desc', true, 4000, 0), field('start_date', optional).isISO8601({ strict: true }), field('end_date', optional).isISO8601({ strict: true })];
module.exports = { newDiscountValidation: discountFields(false), updateDiscountValidation: discountFields(true) };
