'use strict';
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`ALTER TYPE "enum_addons_type" ADD VALUE IF NOT EXISTS 'milk'`);
  },
  async down() {
    // PostgreSQL cannot remove one enum label safely in place. Do not silently destroy data.
    throw new Error('Milk enum rollback requires an explicit data migration');
  },
};
