const { authenticateJWT, authorize } = require('../middleware/authMiddleware');
const { upload } = require('../middleware/upload');
const subscribeController = require('../controllers/subscribeController');
const {
  createSubsValidation,
  deleteSubscribeValidation,
  updateSubscribeValidation,
} = require('../validation/subscribeValidation');

module.exports = (express) => {
  const routes = express.Router();

  routes.post(
    '/',
    authenticateJWT,
    authorize(['Super Admin', 'Admin']),
    upload.single('image'),
    createSubsValidation,
    subscribeController.createSubscription
  );

  routes.get('/', subscribeController.getSubscribes);

  routes.delete(
    '/:id',
    authenticateJWT,
    authorize(['Super Admin']),
    deleteSubscribeValidation,
    subscribeController.deleteSubscribe
  );

  routes.put(
    '/:id',
    authenticateJWT,
    authorize(['Super Admin', 'Admin']),
    upload.single('image'),
    updateSubscribeValidation,
    subscribeController.updateSubscribe
  );

  return routes;
};
