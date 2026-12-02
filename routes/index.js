const authRoutes = require("./authRoutes");
const userRoutes = require("./userRoutes");
const categoryRoutes = require("./categoryRoutes");
const materialRoutes = require("./materialRoutes");
const masterShiftRoutes = require("./masterShiftRoutes");
const merchantRoutes = require("./merchantRoutes");
const productRoutes = require("./productRoutes");
const warehouseRoutes = require("./materialWarehouseRoutes");
const storeRoutes = require("./materialStoreRoutes");
const discountRoutes = require("./discountRoutes");
const cashierRoutes = require("./cashierRoutes");
const purchaseMerchantRoutes = require("./purchaseMerchantRoutes");
const purchaseWarehouseRoutes = require("./purchaseWarehouseRoutes");
const taxRoutes = require("./taxRoutes");
const subscribeRoute = require("./subscribeRoute");
const menuRoutes = require("./menuRoutes");
const diningTableRoutes = require("./diningTableRoutes");
const financeRoutes = require("./financeRoutes");
const posFoundationRoutes = require("./posFoundationRoutes");

module.exports = (express) => {
  const routes = express.Router();

  routes.use("/auth", authRoutes(express));
  routes.use("/user", userRoutes(express));
  routes.use("/category", categoryRoutes(express));
  routes.use("/material", materialRoutes(express));
  routes.use("/shift", masterShiftRoutes(express));
  routes.use("/merchant", merchantRoutes(express));
  routes.use("/product", productRoutes(express));
  routes.use("/material/warehouse", warehouseRoutes(express));
  routes.use("/material/store", storeRoutes(express));
  routes.use("/discount", discountRoutes(express));
  routes.use("/cashier", cashierRoutes(express));
  routes.use("/material/purchase-merchant", purchaseMerchantRoutes(express));
  routes.use("/material/purchase-warehouse", purchaseWarehouseRoutes(express));
  routes.use("/tax", taxRoutes(express));
  routes.use("/subscription", subscribeRoute(express));
  routes.use("/finance", financeRoutes(express));
  routes.use("/menu", menuRoutes(express));
  routes.use("/dining-tables", diningTableRoutes(express));
  routes.use("/pos", posFoundationRoutes(express));

  return routes;
};
