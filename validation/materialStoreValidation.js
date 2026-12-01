const { body } = require('express-validator');
module.exports = { updateMinimumStockStoreValidation: [body('minimum_stock').isInt({ min: 0, max: 2147483647 })] };
