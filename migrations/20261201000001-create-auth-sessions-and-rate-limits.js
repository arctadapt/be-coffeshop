'use strict';
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.createTable('auth_sessions', {
        id: { type: Sequelize.UUID, primaryKey: true, allowNull: false },
        user_id: { type: Sequelize.UUID, allowNull: false, references: { model: 'users', key: 'id' }, onDelete: 'CASCADE' },
        password_fingerprint: { type: Sequelize.STRING(64), allowNull: false },
        expires_at: { type: Sequelize.DATE, allowNull: false },
      }, { transaction });
      await queryInterface.addIndex('auth_sessions', ['user_id', 'expires_at'], { transaction });
      await queryInterface.addIndex('auth_sessions', ['expires_at'], { transaction });
      await queryInterface.createTable('request_rate_limits', {
        key: { type: Sequelize.STRING(64), primaryKey: true, allowNull: false },
        hits: { type: Sequelize.INTEGER, allowNull: false },
        expires_at: { type: Sequelize.DATE, allowNull: false },
      }, { transaction });
      await queryInterface.addIndex('request_rate_limits', ['expires_at'], { transaction });
    });
  },
  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.dropTable('request_rate_limits', { transaction });
      await queryInterface.dropTable('auth_sessions', { transaction });
    });
  },
};
