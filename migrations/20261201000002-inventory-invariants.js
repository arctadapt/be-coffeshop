'use strict';
// PostgreSQL only (the existing database configuration uses PostgreSQL).
// Existing invalid data deliberately aborts the migration; do not silently repair stock.
const stockTables = ['raw_material_warehouses', 'raw_material_stores'];
const itemTables = ['purchase_merchant_items', 'purchase_warehouse_items'];
const historyTables = ['raw_material_store_histories', 'raw_material_warehouse_histories'];
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async transaction => {
      const sql = statement => queryInterface.sequelize.query(statement, { transaction });
      for (const table of stockTables) {
        await sql(`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_nonnegative" CHECK (stock >= 0 AND minimum_stock >= 0)`);
        await sql(`CREATE UNIQUE INDEX "${table}_active_material_unique" ON "${table}" (master_raw_material_id) WHERE "deletedAt" IS NULL`);
      }
      for (const table of itemTables) {
        const purchase = table.replace(/_items$/, '_id');
        await sql(`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_positive_qty" CHECK (qty > 0)`);
        await sql(`CREATE UNIQUE INDEX "${table}_material_unique" ON "${table}" ("${purchase}", raw_material_id)`);
      }
      for (const table of historyTables) await sql(`ALTER TABLE "${table}" ADD CONSTRAINT "${table}_positive_qty" CHECK (qty > 0)`);
    });
  },
  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async transaction => {
      const sql = statement => queryInterface.sequelize.query(statement, { transaction });
      for (const table of stockTables) {
        await sql(`DROP INDEX "${table}_active_material_unique"`);
        await sql(`ALTER TABLE "${table}" DROP CONSTRAINT "${table}_nonnegative"`);
      }
      for (const table of itemTables) await sql(`DROP INDEX "${table}_material_unique"`);
      for (const table of [...itemTables, ...historyTables]) await sql(`ALTER TABLE "${table}" DROP CONSTRAINT "${table}_positive_qty"`);
    });
  },
};
