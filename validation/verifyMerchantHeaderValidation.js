const { header } = require('express-validator');
const { hasMerchant } = require('../utils/tenantScope');

const verifyMerchantHeaderValidation = [
  header('x-merchant-id').isUUID().withMessage('Merchant ID must be a valid UUID').bail()
    .custom((id, { req }) => {
      if (!hasMerchant(req.user, id)) throw new Error('Merchant not accessible');
      return true;
    }),
];
module.exports = { verifyMerchantHeaderValidation };
