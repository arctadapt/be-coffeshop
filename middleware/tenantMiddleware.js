const { assertMerchant, findOwned, findManagedUser, hasMerchant, denied } = require('../utils/tenantScope');
const { getCurrentDay, checkRangeTime } = require('../utils/date');

const protect = (check) => async (req, res, next) => {
  try { await check(req); next(); } catch (error) { next(error); }
};
const requireActiveTenant = (req, res, next) => {
  if (!req.user?.merchant?.length) return next({ status: 403, message: 'No active merchant access' });
  next();
};
const merchantHeader = protect(async (req) => {
  const id = req.get('x-merchant-id');
  assertMerchant(req.user, id);
  req.merchantId = id;
});
const merchantBody = (field = 'merchant_id', optional = false) => protect(async (req) => {
  const id = req.body?.[field];
  if (optional && id === undefined) return;
  assertMerchant(req.user, id);
  if (req.tenantResource?.merchant_id && req.tenantResource.merchant_id !== id) throw denied();
});
const resource = (model, field = 'id', source = 'params', optional = false) => protect(async (req) => {
  const id = req[source]?.[field];
  if (optional && id === undefined) return;
  const record = await findOwned(req.user, model, id, { merchantId: req.merchantId, transaction: req.transaction });
  if (source === 'params') req.tenantResource = record;
});
const managedUser = (field = 'id', source = 'params') => protect(async (req) => {
  await findManagedUser(req.user, req[source]?.[field], { transaction: req.transaction });
});
const shiftAssignment = protect(async (req) => {
  const shift = await findOwned(req.user, 'master_shift', req.body?.shift_id);
  await findManagedUser(req.user, req.body?.user_id, { merchantId: shift.merchant_id });
  if (req.params.id) {
    const old = await findOwned(req.user, 'shift_schedule', req.params.id);
    await findManagedUser(req.user, old.user_id);
  }
});
const cashierOrder = protect(async (req) => {
  const shift = req.user.shifts?.find(s => s.day === getCurrentDay() && checkRangeTime(s.start_time, s.end_time));
  if (!shift || !hasMerchant(req.user, shift.merchant_id)) throw denied();
  req.orderMerchantId = shift.merchant_id;
  if (!Array.isArray(req.body?.products)) return;
  for (const item of req.body.products) {
    await findOwned(req.user, 'product', item?.id, { merchantId: req.orderMerchantId });
    if (Array.isArray(item.addons)) {
      for (const entry of item.addons) {
        const addon = await findOwned(req.user, 'addon', entry?.id, { merchantId: req.orderMerchantId });
        if (addon.product_id !== item.id) throw denied();
      }
    }
  }
});
const cashierDiscounts = protect(async (req) => {
  const order = await findOwned(req.user, 'transaction', req.params.id);
  if (!Array.isArray(req.body?.discounts)) return;
  for (const item of req.body.discounts) await findOwned(req.user, 'discount', item?.id, { merchantId: order.merchant_id });
});
module.exports = { requireActiveTenant, merchantHeader, merchantBody, resource, managedUser, shiftAssignment, cashierOrder, cashierDiscounts };
