const { body, validationResult } = require('express-validator');
const validatePhoto = require('./validateFoto');

function field(name, optional) {
  const chain = body(name);
  const required = optional ? chain.optional() : chain.exists().bail();
  return required.custom(value => {
    if (!['string', 'number', 'boolean'].includes(typeof value)) throw new Error('Expected a scalar value');
    return true;
  }).bail();
}
const text = (name, optional = false, max = 100, min = 2) => field(name, optional).isString().bail().trim().isLength({ min, max });
const price = (optional = false) => field('price', optional).isInt({ min: 0, max: 2147483647 }).bail().toInt();
const percentage = (optional = false) => field('percentage', optional).isInt({ min: 0, max: 100 }).bail().toInt();
const uuid = (name, optional = false) => field(name, optional).isUUID();
const photo = (required = false) => body('photo').custom((value, context) => {
  if (!required && !context.req.file) return true;
  return validatePhoto(value, context);
});
function validate(req, res, next) {
  const errors = validationResult(req);
  return errors.isEmpty() ? next() : next({ status: 422, errors: errors.array() });
}
module.exports = { field, text, price, percentage, uuid, photo, validate };
