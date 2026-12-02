'use strict';
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.sequelize.query('ALTER TABLE pos_shifts ADD COLUMN opened_session_id uuid', {transaction});
    });
  },
  async down() { throw new Error('Use a reviewed data-preserving POS migration'); }
};
