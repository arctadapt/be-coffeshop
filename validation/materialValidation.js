const { body } = require('express-validator');
const name = () => body('name').isString().bail().trim().isLength({ min: 2, max: 50 });
const unit = () => body('unit').isString().bail().trim().isLength({ min: 2, max: 50 });
module.exports = {
  storeMasterMaterialValidation: [name(), unit(), body('merchant_id').isUUID()],
  updateMasterMaterialValidation: [name().optional(), unit().optional(), body('merchant_id').optional().isUUID()],
};
