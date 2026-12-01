const { randomUUID } = require('crypto');
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');
const { assertMerchant, denied } = require('../utils/tenantScope');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tableFields = 'id, label, qr_token, active, created_at, updated_at';
const select = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const present = row => ({ ...row, qr_path: '/table/' + row.qr_token });
const handle = fn => async (req, res, next) => {
  try { res.set('Cache-Control', 'no-store'); await fn(req, res); }
  catch (error) { next(error); }
};
const list = handle(async (req, res) => {
  assertMerchant(req.user, req.merchantId);
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 50);
  if (!Number.isInteger(page) || page < 1 || page > 1000 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw { status: 422 };
  const rows = await select('SELECT ' + tableFields + ' FROM dining_tables WHERE merchant_id = :merchant ORDER BY label, id LIMIT :limit OFFSET :offset', { merchant: req.merchantId, limit, offset: (page - 1) * limit });
  res.sendSuccess(rows.map(present), 'Dining tables fetched');
});
const create = handle(async (req, res) => {
  assertMerchant(req.user, req.merchantId);
  const label = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
  if (!label || label.length > 40 || /[\x00-\x1f\x7f]/.test(label)) throw { status: 422 };
  const rows = await select('INSERT INTO dining_tables (id, merchant_id, label, qr_token) VALUES (:id, :merchant, :label, :token) ON CONFLICT DO NOTHING RETURNING ' + tableFields, { id: randomUUID(), merchant: req.merchantId, label, token: randomUUID() });
  if (!rows.length) throw { status: 409, message: 'Table label already exists' };
  res.sendSuccess(present(rows[0]), 'Dining table created', 201);
});
const update = handle(async (req, res) => {
  assertMerchant(req.user, req.merchantId);
  if (!uuid.test(req.params.id) || typeof req.body?.active !== 'boolean') throw { status: 422 };
  const rows = await select('UPDATE dining_tables SET active = :active, updated_at = now() WHERE id = :id AND merchant_id = :merchant RETURNING ' + tableFields, { active: req.body.active, id: req.params.id, merchant: req.merchantId });
  if (!rows.length) throw denied();
  res.sendSuccess(present(rows[0]), 'Dining table updated');
});
const resolve = handle(async (req, res) => {
  if (!uuid.test(req.params.token)) throw denied();
  const rows = await select('SELECT label FROM dining_tables WHERE qr_token = :token AND merchant_id = :merchant AND active = true', { token: req.params.token, merchant: req.publicMerchantId });
  if (!rows.length) throw denied();
  res.sendSuccess({ label: rows[0].label, ordering_enabled: false }, 'Dining table verified');
});
module.exports = { list, create, update, resolve };
