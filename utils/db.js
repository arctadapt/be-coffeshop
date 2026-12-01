const { sequelize } = require('../models');
const dbTransaction = (callback) => sequelize.transaction(callback);
async function rollbackIfOpen(transaction) {
  if (!transaction || transaction.finished) return;
  try { await transaction.rollback(); }
  catch { console.error('Database rollback failed'); }
}
module.exports = { dbTransaction, rollbackIfOpen };
