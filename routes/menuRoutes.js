const menu = require('../controllers/menuController');
const tables = require('../controllers/diningTableController');
const checkout = require('../controllers/tableQuoteController');
module.exports = express => {
  const routes = express.Router();
  routes.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  routes.use(menu.publicMerchant);
  routes.get('/tables/:token', tables.resolve);
  routes.post('/tables/:token/quote', checkout.quote);
  routes.get('/categories', menu.categories);
  routes.get('/products', menu.products);
  routes.get('/products/:id', menu.detail);
  return routes;
};
