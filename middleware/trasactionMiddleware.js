const { sequelize } = require('../models');
const { rollbackIfOpen } = require('../utils/db');

async function transactionMiddleware(req, res, next) {
  try {
    const transaction = await sequelize.transaction();
    req.transaction = transaction;
    let finalization;
    let responded = false;
    let closed = false;
    req.finalizeTransaction = (commit) => {
      if (!finalization) finalization = Promise.resolve().then(async () => {
        if (commit) {
          try { await transaction.commit(); }
          catch (error) { await rollbackIfOpen(transaction); throw error; }
        } else await rollbackIfOpen(transaction);
      });
      return finalization;
    };
    const sendJson = res.json.bind(res);
    res.json = (body) => {
      if (responded || closed || res.destroyed) return res;
      responded = true;
      req.finalizeTransaction(res.statusCode < 400).then(() => {
        if (!res.destroyed) sendJson(body);
      }).catch(() => {
        if (!res.destroyed && !res.headersSent) {
          res.status(500);
          sendJson({ status: 500, message: 'Failed to save the changes, please try again', data: [], errors: [] });
        }
      });
      return res;
    };
    res.on('close', () => {
      closed = true;
      void req.finalizeTransaction(false).catch(() => {});
    });
    next();
  } catch (error) { next(error); }
}
module.exports = { transactionMiddleware };
