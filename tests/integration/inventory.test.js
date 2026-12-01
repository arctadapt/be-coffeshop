// Requires a disposable, migrated PostgreSQL test database. No external services.
const { randomUUID } = require('node:crypto');
const { assertTestDatabase } = require('../setup/guard');
assertTestDatabase();
const db = require('../../models');
const { createPurchase, changePurchase } = require('../../utils/procurement');
const { recapMaterial } = require('../../utils/inventoryResource');

async function fixture(stock = 10) {
  const key = `inventory-${randomUUID()}`;
  const merchant = await db.merchant.create({ merchant_name: key, logo: 'fixture.png', address: 'Fixture', merchant_type: 'Main' });
  const user = await db.user.create({ userName: key, firstName: 'Test', lastName: 'Fixture', email: `${key}@example.invalid`, password: 'not-a-login-fixture' });
  await user.addMerchant(merchant.id);
  const account = { id: user.id, merchant: [{ id: merchant.id }] };
  const material = await db.master_raw_material.create({ merchant_id: merchant.id, name: 'Beans', unit: 'gram' });
  const warehouse = await db.raw_material_warehouse.create({ master_raw_material_id: material.id, stock, minimum_stock: 2, stock_status: stock >= 2 ? 'safe' : stock ? 'restock' : 'empty' });
  const store = await db.raw_material_store.create({ master_raw_material_id: material.id });
  const request = qty => createPurchase('merchant', account, { merchant_id: merchant.id, desc: 'Fixture', materials: [{ id: material.id, qty }] });
  return { merchant, account, material, warehouse, store, request };
}

describe('Inventory transaction invariants (PostgreSQL)', () => {
  afterAll(async () => { await db.sequelize.close(); });
  test('simultaneous approvals cannot spend the same warehouse stock', async () => {
    const f = await fixture(10);
    const first = await f.request(6);
    const second = await f.request(6);
    const results = await Promise.allSettled([first, second].map(p => changePurchase('merchant', f.account, p.id, 'approved')));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected').reason.status).toBe(409);
    await f.warehouse.reload(); await f.store.reload();
    expect(f.warehouse.stock).toBe(4); expect(f.store.stock).toBe(6);
    expect(await db.raw_material_store_history.count({ where: { raw_material_id: f.material.id } })).toBe(1);
  });
  test('same purchase approved concurrently only moves stock once', async () => {
    const f = await fixture(); const p = await f.request(4);
    const results = await Promise.allSettled([1, 2].map(() => changePurchase('merchant', f.account, p.id, 'approved')));
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    await f.warehouse.reload(); await f.store.reload();
    expect(f.warehouse.stock).toBe(6); expect(f.store.stock).toBe(4);
  });
  test('recap and rollback preserve balances when stock is already consumed', async () => {
    const f = await fixture(); const p = await f.request(4);
    await changePurchase('merchant', f.account, p.id, 'approved');
    await recapMaterial(f.account, f.material.id, 3);
    await expect(changePurchase('merchant', f.account, p.id, 'rejected', true)).rejects.toMatchObject({ status: 409 });
    await f.warehouse.reload(); await f.store.reload(); await p.reload();
    expect(f.warehouse.stock).toBe(6); expect(f.store.stock).toBe(1); expect(p.status).toBe('approved');
  });
  test('cross-merchant purchase is denied even with access to both merchants', async () => {
    const a = await fixture(), b = await fixture();
    const account = { ...a.account, merchant: [...a.account.merchant, ...b.account.merchant] };
    await expect(createPurchase('merchant', account, { merchant_id: a.merchant.id, desc: 'Invalid', materials: [{ id: b.material.id, qty: 1 }] })).rejects.toMatchObject({ status: 404 });
  });
  test('migration prevents negative stock and duplicate active stock rows', async () => {
    const f = await fixture();
    await expect(f.warehouse.update({ stock: -1 })).rejects.toThrow();
    await expect(db.raw_material_store.create({ master_raw_material_id: f.material.id })).rejects.toThrow();
  });
});
