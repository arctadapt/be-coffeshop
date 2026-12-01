const menu = require('../controllers/menuController');
module.exports = express => {
  const routes = express.Router();
  routes.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  routes.use(menu.publicMerchant);
  routes.get('/categories', menu.categories);
  routes.get('/products', menu.products);
  routes.get('/products/:id', menu.detail);
  return routes;
};
