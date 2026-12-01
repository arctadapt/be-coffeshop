const { validate } = require('../validation/masterDataValidation');
const tenant = require('../middleware/tenantMiddleware');
const { authorize, authenticateJWT } = require('../middleware/authMiddleware');
const { newDiscountValidation, updateDiscountValidation } = require('../validation/discountValidation');
const discountController = require('../controllers/discountController');


module.exports = (express) => {
    const routes = express.Router();

    routes.get(
        '/',
        authenticateJWT,
        authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
        tenant.merchantHeader,
        discountController.index
    )

    routes.get(
        '/:id',
        authenticateJWT,
        authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
        tenant.merchantHeader,
        tenant.resource('discount'),
        discountController.indexById
    )

    routes.post(
        '/',
        authenticateJWT,
        authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
        tenant.merchantBody(),
        newDiscountValidation,
        validate,
        discountController.create
    );

    routes.put(
        '/:id',
        authenticateJWT,
        authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
        tenant.resource('discount'), tenant.merchantBody('merchant_id', true),
        updateDiscountValidation,
        validate,
        discountController.update
    )

    routes.delete(
        '/:id',
        authenticateJWT,
        authorize(['Owner', 'Head Manager']),
    tenant.requireActiveTenant,
        tenant.resource('discount'),
        discountController.delete
    )

    return routes;
}