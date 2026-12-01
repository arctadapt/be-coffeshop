const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { pickDefined, assertDateRange, shiftValues } = require('../../utils/masterData');

function load(file, stubs) {
  const original = Module._load;
  const path = require.resolve(file);
  delete require.cache[path];
  Module._load = function(request, parent, ...args) {
    return Object.hasOwn(stubs, request) ? stubs[request] : original.call(this, request, parent, ...args);
  };
  try { return require(path); } finally { Module._load = original; }
}
test('partial update preserves omitted fields and permits zero/false', () => {
  assert.deepEqual(pickDefined({ name: undefined, price: 0, is_active: false, merchant_id: 'other' }, ['name', 'price', 'is_active']), { price: 0, is_active: false });
});
test('discount dates must be ordered and valid', () => {
  assert.doesNotThrow(() => assertDateRange('2026-01-01', '2026-01-02'));
  assert.throws(() => assertDateRange('2026-01-02', '2026-01-01'), { status: 422 });
  assert.throws(() => assertDateRange('invalid', '2026-01-01'), { status: 422 });
  assert.throws(() => assertDateRange('2026-01-01', '2026-01-01'), { status: 422 });
});
test('shift partial updates preserve ownership and normalize database TIME', () => {
  const existing = { shift_name: 'Morning', start_time: '08:00:00', end_time: '16:00:00', day: 'Monday', merchant_id: 'A' };
  assert.deepEqual(shiftValues(existing, { end_time: '17:00' }), { ...existing, start_time: '08:00', end_time: '17:00', unique_id: 'Morning|08:00|17:00|Monday|A' });
  assert.throws(() => shiftValues(existing, { start_time: '18:00' }), { status: 422 });
});
test('duplicate name query is scoped and excludes current record', async () => {
  const ne = Symbol('ne');
  const { assertUnique } = load('../../utils/masterDataQuery', { sequelize: { Op: { ne } } });
  let query;
  await assertUnique({ findOne: async q => { query = q; return null; } }, { merchant_id: 'A', name: 'Coffee', deletedAt: null }, 'own');
  assert.equal(query.where.merchant_id, 'A');
  assert.equal(query.where.id[ne], 'own');
  await assert.rejects(assertUnique({ findOne: async () => ({ id: 'other' }) }, { merchant_id: 'A', name: 'Coffee' }), { status: 409 });
});
test('image replacement deletes old file only after successful persistence', async () => {
  const calls = [];
  const { withMasterImage } = load('../../utils/masterImage', { '../middleware/upload': { saveFile: () => { calls.push('save'); return 'new.png'; }, deleteFile: f => calls.push(`delete ${f}`) } });
  const req = { file: { buffer: Buffer.from('x'), originalname: 'x.png' } };
  await withMasterImage(req, 'old.png', async path => { calls.push(`persist ${path}`); });
  assert.deepEqual(calls, ['save', 'persist new.png', 'delete old.png']);
  calls.length = 0;
  await assert.rejects(withMasterImage(req, 'old.png', async () => { throw new Error('DB failed'); }));
  assert.deepEqual(calls, ['save', 'delete new.png']);
  calls.length = 0;
  assert.equal(await withMasterImage({}, 'old.png', async path => path), 'old.png');
  assert.deepEqual(calls, []);
});
test('product update persists allowed fields and rejects cross-merchant category transfer', async () => {
  const record = { id: 'P', category_id: 'C', name: 'Coffee', image_path: 'old.png', async update(values) { Object.assign(this, values); } };
  const controller = load('../../controllers/productController', {
    '../models': { product: {}, addon: {}, category: {} },
    '../utils/tenantScope': { findOwned: async (user, model, id, options = {}) => {
      if (model === 'product') return record;
      if (id === 'B' && options.merchantId === 'A') throw Object.assign(new Error('Denied'), { status: 404 });
      return { id, merchant_id: id === 'B' ? 'B' : 'A' };
    } },
    '../utils/masterDataQuery': { assertUnique: async () => {} },
    '../utils/masterImage': { withMasterImage: async (req, old, persist) => persist(old) },
  });
  const res = { sendSuccess: () => {} };
  const req = { user: {}, params: { id: 'P' }, body: { price: 20000, desc: 'New', recipe: 'Recipe', category_id: 'D', merchant_id: 'B' } };
  await controller.update(req, res, error => { throw error; });
  assert.equal(record.price, 20000); assert.equal(record.desc, 'New'); assert.equal(record.recipe, 'Recipe'); assert.equal(record.category_id, 'D'); assert.equal(record.merchant_id, undefined);
  let failure;
  await controller.update({ ...req, body: { category_id: 'B' } }, res, error => { failure = error; });
  assert.equal(failure.status, 404); assert.equal(record.category_id, 'D');
});
test('category deletion with active products is rejected without mutation', async () => {
  const data = { id: 'C', merchant_id: 'A', async update() { assert.fail('Cannot delete a category with active products'); } };
  const controller = load('../../controllers/categoryController', {
    '../models': { category: {}, product: { findOne: async () => ({ id: 'P' }) } },
    '../utils/tenantScope': { findOwned: async () => data },
    '../utils/masterDataQuery': { assertUnique: async () => {} },
    '../utils/masterImage': { withMasterImage: async () => assert.fail('Unexpected image write') },
  });
  let failure;
  await controller.destroy({ user: {}, params: { id: 'C' } }, { sendSuccess: () => assert.fail('Unexpected success') }, err => { failure = err; });
  assert.equal(failure.status, 409);
});
test('discount patch validates the merged date range and preserves tenant', async () => {
  const record = { id: 'D', merchant_id: 'A', name: 'Promo', start_date: '2026-01-01', end_date: '2026-01-31', async update(values) { Object.assign(this, values); } };
  let duplicateWhere;
  const controller = load('../../controllers/discountController', {
    '../models': { discount: {} },
    '../utils/tenantScope': { findOwned: async () => record },
    '../utils/masterDataQuery': { assertUnique: async (model, where, id) => { duplicateWhere = { where, id }; } },
  });
  const req = { user: {}, params: { id: 'D' }, body: { percentage: 0 } };
  await controller.update(req, { sendSuccess() {} }, err => { throw err; });
  assert.equal(record.percentage, 0); assert.equal(record.merchant_id, 'A');
  assert.deepEqual(duplicateWhere, { where: { merchant_id: 'A', name: 'Promo', deletedAt: null }, id: 'D' });
  let failure;
  await controller.update({ ...req, body: { start_date: '2026-02-01' } }, {}, err => { failure = err; });
  assert.equal(failure.status, 422);
  assert.equal(record.start_date, '2026-01-01');
});
test('tax update accepts false and zero without changing ownership', async () => {
  const record = { id: 'T', merchant_id: 'A', name: 'Tax', is_active: true, percentage: 10, async update(values) { Object.assign(this, values); } };
  const controller = load('../../controllers/taxController', {
    '../models': { tax: {} },
    '../utils/tenantScope': { findOwned: async () => record },
    '../utils/masterDataQuery': { assertUnique: async () => {} },
  });
  await controller.update({ user: {}, params: { id: 'T' }, body: { percentage: 0, is_active: false, merchant_id: 'B' } }, { sendSuccess() {} }, err => { throw err; });
  assert.equal(record.percentage, 0); assert.equal(record.is_active, false); assert.equal(record.merchant_id, 'A');
});
