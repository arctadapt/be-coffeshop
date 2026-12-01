# REST API inventory — Phase 06

Static source inventory. Listed routes are declarations, not successful HTTP tests. Read handlers and validators for payloads and authorization. Public catalog is opt-in. Staff catalog remains authenticated.

| Method | Route | Source | Declared authentication |
| --- | --- | --- | --- |
| POST | `/v1/auth/register` | `routes/authRoutes.js:18` | Other / public — inspect handler |
| POST | `/v1/auth/login` | `routes/authRoutes.js:25` | Other / public — inspect handler |
| POST | `/v1/auth/refresh` | `routes/authRoutes.js:26` | Other / public — inspect handler |
| GET | `/v1/auth/me` | `routes/authRoutes.js:27` | JWT |
| DELETE | `/v1/auth/logout` | `routes/authRoutes.js:28` | JWT |
| POST | `/v1/auth/forgot-password` | `routes/authRoutes.js:29` | Other / public — inspect handler |
| GET | `/v1/auth/validate-token/:token` | `routes/authRoutes.js:36` | Other / public — inspect handler |
| POST | `/v1/auth/check-token-pin/:token` | `routes/authRoutes.js:37` | Other / public — inspect handler |
| POST | `/v1/auth/reset-password/:token` | `routes/authRoutes.js:44` | Other / public — inspect handler |
| POST | `/v1/auth/midtrans/callback` | `routes/authRoutes.js:51` | Other / public — inspect handler |
| PUT | `/v1/auth/update-subscribe` | `routes/authRoutes.js:52` | JWT |
| GET | `/v1/auth/subscription-payment` | `routes/authRoutes.js:60` | JWT |
| POST | `/v1/auth/subscription-payment/:orderId/reconcile` | `routes/authRoutes.js:61` | JWT |
| GET | `/v1/auth/refresh-profile` | `routes/authRoutes.js:62` | JWT |
| GET | `/v1/user/roles` | `routes/userRoutes.js:16` | JWT |
| POST | `/v1/user` | `routes/userRoutes.js:23` | JWT |
| GET | `/v1/user` | `routes/userRoutes.js:32` | JWT |
| GET | `/v1/user/:id` | `routes/userRoutes.js:39` | JWT |
| PUT | `/v1/user/:id` | `routes/userRoutes.js:47` | JWT |
| DELETE | `/v1/user/:id` | `routes/userRoutes.js:57` | JWT |
| POST | `/v1/user/assign-merchant` | `routes/userRoutes.js:65` | JWT |
| POST | `/v1/user/admin` | `routes/userRoutes.js:74` | JWT |
| POST | `/v1/category` | `routes/categoryRoutes.js:16` | JWT |
| GET | `/v1/category` | `routes/categoryRoutes.js:28` | JWT |
| PUT | `/v1/category/:id` | `routes/categoryRoutes.js:30` | JWT |
| DELETE | `/v1/category/:id` | `routes/categoryRoutes.js:42` | JWT |
| GET | `/v1/material` | `routes/materialRoutes.js:13` | JWT |
| GET | `/v1/material/:id` | `routes/materialRoutes.js:22` | JWT |
| PUT | `/v1/material/:id` | `routes/materialRoutes.js:32` | JWT |
| POST | `/v1/material` | `routes/materialRoutes.js:42` | JWT |
| DELETE | `/v1/material/:id` | `routes/materialRoutes.js:52` | JWT |
| PUT | `/v1/shift/assign/:id` | `routes/masterShiftRoutes.js:15` | JWT |
| POST | `/v1/shift/assign` | `routes/masterShiftRoutes.js:26` | JWT |
| POST | `/v1/shift` | `routes/masterShiftRoutes.js:37` | JWT |
| GET | `/v1/shift` | `routes/masterShiftRoutes.js:48` | JWT |
| GET | `/v1/shift/:id` | `routes/masterShiftRoutes.js:55` | JWT |
| PUT | `/v1/shift/:id` | `routes/masterShiftRoutes.js:64` | JWT |
| DELETE | `/v1/shift/:id` | `routes/masterShiftRoutes.js:75` | JWT |
| POST | `/v1/merchant` | `routes/merchantRoutes.js:13` | JWT |
| GET | `/v1/merchant` | `routes/merchantRoutes.js:23` | JWT |
| DELETE | `/v1/merchant/:id` | `routes/merchantRoutes.js:31` | JWT |
| PUT | `/v1/merchant/:id` | `routes/merchantRoutes.js:40` | JWT |
| GET | `/v1/product/addon` | `routes/productRoutes.js:18` | JWT |
| GET | `/v1/product/addon/:id` | `routes/productRoutes.js:19` | JWT |
| POST | `/v1/product/addon` | `routes/productRoutes.js:20` | JWT |
| PUT | `/v1/product/addon/:id` | `routes/productRoutes.js:30` | JWT |
| DELETE | `/v1/product/addon/:id` | `routes/productRoutes.js:40` | JWT |
| POST | `/v1/product` | `routes/productRoutes.js:49` | JWT |
| GET | `/v1/product` | `routes/productRoutes.js:61` | JWT |
| GET | `/v1/product/:id` | `routes/productRoutes.js:63` | JWT |
| PUT | `/v1/product/:id` | `routes/productRoutes.js:72` | JWT |
| DELETE | `/v1/product/:id` | `routes/productRoutes.js:84` | JWT |
| GET | `/v1/material/warehouse/all` | `routes/materialWarehouseRoutes.js:12` | JWT |
| GET | `/v1/material/warehouse/:id` | `routes/materialWarehouseRoutes.js:19` | JWT |
| POST | `/v1/material/warehouse` | `routes/materialWarehouseRoutes.js:27` | JWT |
| PUT | `/v1/material/warehouse/:id` | `routes/materialWarehouseRoutes.js:36` | JWT |
| GET | `/v1/material/store/all` | `routes/materialStoreRoutes.js:11` | JWT |
| GET | `/v1/material/store/:id` | `routes/materialStoreRoutes.js:18` | JWT |
| PUT | `/v1/material/store/:id` | `routes/materialStoreRoutes.js:26` | JWT |
| GET | `/v1/discount` | `routes/discountRoutes.js:11` | JWT |
| GET | `/v1/discount/:id` | `routes/discountRoutes.js:20` | JWT |
| POST | `/v1/discount` | `routes/discountRoutes.js:30` | JWT |
| PUT | `/v1/discount/:id` | `routes/discountRoutes.js:41` | JWT |
| DELETE | `/v1/discount/:id` | `routes/discountRoutes.js:52` | JWT |
| POST | `/v1/cashier/create-order` | `routes/cashierRoutes.js:22` | JWT |
| PUT | `/v1/cashier/:id/confirm-payment` | `routes/cashierRoutes.js:32` | JWT |
| PUT | `/v1/cashier/:id/update-payment` | `routes/cashierRoutes.js:42` | JWT |
| GET | `/v1/cashier/transaction` | `routes/cashierRoutes.js:52` | JWT |
| GET | `/v1/cashier/transaction/:id` | `routes/cashierRoutes.js:60` | JWT |
| PUT | `/v1/cashier/material-recap` | `routes/cashierRoutes.js:70` | JWT |
| POST | `/v1/cashier/payment-recap` | `routes/cashierRoutes.js:79` | JWT |
| POST | `/v1/material/purchase-merchant` | `routes/purchaseMerchantRoutes.js:14` | JWT |
| GET | `/v1/material/purchase-merchant/all` | `routes/purchaseMerchantRoutes.js:23` | JWT |
| PUT | `/v1/material/purchase-merchant/:id` | `routes/purchaseMerchantRoutes.js:31` | JWT |
| PUT | `/v1/material/purchase-merchant/:id/rollback` | `routes/purchaseMerchantRoutes.js:39` | JWT |
| GET | `/v1/material/purchase-merchant/history` | `routes/purchaseMerchantRoutes.js:47` | JWT |
| POST | `/v1/material/purchase-warehouse` | `routes/purchaseWarehouseRoutes.js:14` | JWT |
| GET | `/v1/material/purchase-warehouse/all` | `routes/purchaseWarehouseRoutes.js:23` | JWT |
| PUT | `/v1/material/purchase-warehouse/:id` | `routes/purchaseWarehouseRoutes.js:31` | JWT |
| PUT | `/v1/material/purchase-warehouse/:id/rollback` | `routes/purchaseWarehouseRoutes.js:39` | JWT |
| GET | `/v1/material/purchase-warehouse/history` | `routes/purchaseWarehouseRoutes.js:47` | JWT |
| POST | `/v1/tax` | `routes/taxRoutes.js:14` | JWT |
| GET | `/v1/tax` | `routes/taxRoutes.js:25` | JWT |
| PUT | `/v1/tax/:id` | `routes/taxRoutes.js:34` | JWT |
| PATCH | `/v1/tax/:id/status` | `routes/taxRoutes.js:46` | JWT |
| DELETE | `/v1/tax/:id` | `routes/taxRoutes.js:55` | JWT |
| POST | `/v1/subscription` | `routes/subscribeRoute.js:13` | JWT |
| GET | `/v1/subscription` | `routes/subscribeRoute.js:22` | Other / public — inspect handler |
| DELETE | `/v1/subscription/:id` | `routes/subscribeRoute.js:24` | JWT |
| PUT | `/v1/subscription/:id` | `routes/subscribeRoute.js:32` | JWT |
| GET | `/v1/finance` | `routes/financeRoutes.js:9` | JWT |
| GET | `/v1/menu/categories` | `routes/menuRoutes.js:6` | Merchant allowlist |
| GET | `/v1/menu/products` | `routes/menuRoutes.js:7` | Merchant allowlist |
| GET | `/v1/menu/products/:id` | `routes/menuRoutes.js:8` | Merchant allowlist |

**94 declared `/v1` endpoints**, plus `GET /health` and image delivery `/uploads/:name`. Auth labels are static indicators only, not proof of authorization correctness.
