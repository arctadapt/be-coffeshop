const { transaction_summary } = require('../models');
const { pagination } = require('../utils/cashierPagination');
const { validationResult } = require('express-validator');

let self = {};

self.index = async (req, res, next) => {
  const errors = validationResult(req);
  if (!errors?.isEmpty()) return next({ status: 422, errors: errors.array() });

  const merchantId = req.merchantId;

  try {
    const page = pagination(req.query);
    const summary = await transaction_summary.findAll({
      where: { merchant_id: merchantId },
      include: [{ association: 'payments' }],
      order: [['start_date', 'DESC'], ['id', 'ASC']],
      limit: page.limit, offset: page.offset,
    });

    res.set('X-Page', String(page.page));
    res.set('X-Limit', String(page.limit));
    res.sendSuccess(summary, 'Get all recaps payment successfully');
  } catch (error) {
    next(error);
  }
};

module.exports = self;
