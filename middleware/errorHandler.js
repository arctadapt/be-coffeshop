const { publicErrors, publicMessage } = require('../utils/publicResponse');
const { rollbackIfOpen } = require('../utils/db');
const { logger } = require('../utils');
module.exports = async (err, req, res, next) => {
  if (res.headersSent) return next(err);
  let status = err.status || err.statusCode;
  if (err.code === 'LIMIT_FILE_SIZE' || err.type === 'entity.too.large') status = 413;
  if (err.name === 'SequelizeUniqueConstraintError') status = 409;
  if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;
  if (status >= 500) logger.error('Request failed', { status, method: req.method });
  if (!req.finalizeTransaction) await rollbackIfOpen(req.transaction);
  if (res.destroyed) return;
  return res.status(status).json({ status, message: publicMessage(status), data: [], errors: publicErrors(err.errors) });
};
