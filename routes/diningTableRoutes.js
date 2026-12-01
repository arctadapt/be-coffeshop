const tenant = require('../middleware/tenantMiddleware');
const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const tables = require('../controllers/diningTableController');
module.exports = express => {
  const router = express.Router();
  router.use(authenticateJWT, authorize(['Owner','Head Manager','Store Manager']), tenant.requireActiveTenant, tenant.merchantHeader);
  router.get('/', tables.list);
  router.post('/', tables.create);
  router.patch('/:id', tables.update);
  return router;
};
