const { body } = require('express-validator');
const minimum = () => body('minimum_stock').isInt({ min: 0, max: 2147483647 });
module.exports = { storeWarehouseValidation: [body('master_raw_material_id').isUUID(), body('stock').isInt({ min: 0, max: 2147483647 }), minimum()], updateMaterialWarehouseValidation: [minimum()] };
