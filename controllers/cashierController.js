const { transaction } = require('../models');
const { validationResult } = require('express-validator');
const { recapMaterial } = require('../utils/inventoryResource');
const orders = require('../utils/cashierOrder');
const { createRecap } = require('../utils/cashierRecap');
const { pagination } = require('../utils/cashierPagination');
const { denied } = require('../utils/tenantScope');
const self = {};

const handle = (handler) => async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try { return await handler(req, res); } catch (error) { next(error); }
};
self.createOrder = handle(async (req, res) => res.sendSuccess(await orders.createOrder(req.user, req.orderMerchantId, req.body), 'Order created successfully', 201));
self.confirmPayment = handle(async (req, res) => res.sendSuccess(await orders.confirmPayment(req.user, req.params.id, req.body), 'Payment confirmed successfully'));
self.updatePayment = handle(async (req, res) => res.sendSuccess(await orders.updatePayment(req.user, req.params.id, req.body), 'Transaction updated successfully'));

self.getTransaction = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors?.isEmpty()) return next({ status: 422, errors: errors.array() });

  const merchantId = req.merchantId;

  const userRole = req.user.role;
  const filteredStatus =
    userRole === 'Store Staff' ? { status_payment: 'pending' } : {};

  try {
    const page = pagination(req.query);
    const transactionData = await transaction.findAll({
      where: { merchant_id: merchantId, ...filteredStatus },
      order: [['createdAt', 'DESC'], ['id', 'ASC']],
      limit: page.limit, offset: page.offset,
      attributes: { exclude: ['order_snapshot'] },
      include: [
        {
          association: 'receipt',
          attributes: ['order_id', 'customer_name', 'order_type'],
          include: [
            {
              association: 'user',
              attributes: ['id', 'firstName', 'lastName', 'userName', 'email'],
            },
          ],
        },
        {
          association: 'discounts',
          through: {
            attributes: ['amount'],
          },
          attributes: [
            'id',
            'name',
            'percentage',
            'desc',
            'start_date',
            'end_date',
          ],
        },
        {
          association: 'taxes',
          through: {
            attributes: ['amount'],
          },
          attributes: ['id', 'name', 'percentage', 'desc'],
        },
      ],
    });

    res.set('X-Page', String(page.page));
    res.set('X-Limit', String(page.limit));
    res.sendSuccess(transactionData, 'Get transaction successfully');
  } catch (error) {
    next(error);
  }
};

self.getTransactionDetail = handle(async (req, res) => {
  const order = req.tenantResource;
  if (!order || (req.user.role === 'Store Staff' && order.status_payment !== 'pending')) throw denied();
  return res.sendSuccess(await orders.receiptDetail(order), 'Get transactions successfully');
});

self.materialRecap = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return next({ status: 422, errors: errors.array() });
  try {
    const material = await recapMaterial(req.user, req.body.material_id, req.body.qty_used);
    return res.sendSuccess(material, 'Recap merchant material successfully');
  } catch (error) { next(error); }
};

self.paymentRecap = handle(async (req, res) => res.sendSuccess(await createRecap(req.user, req.body, req.get('x-merchant-id')), 'Payment recap successfully', 201));
module.exports = self;
