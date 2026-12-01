'use strict';
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('change_subscribes', {
      id: {
        allowNull: false,
        primaryKey: true,
        type: Sequelize.UUID,
      },
      subscribe_exist_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: {
          model: 'subscribe_exists',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      start_date: {
        allowNull: false,
        type: Sequelize.DATE
      },
      end_date: {
        allowNull: false,
        type: Sequelize.DATE
      },
      order_id: {
        allowNull: false,
        type: Sequelize.STRING
      },
      payment_type: {
        allowNull: true,
        type: Sequelize.STRING
      },
      transaction_status: {
        allowNull: false,
        type: Sequelize.STRING
      },
      gross_amount: {
        allowNull: false,
        type: Sequelize.INTEGER
      },
      snap_token: {
        allowNull: true,
        type: Sequelize.STRING
      },
      createdAt: {
        allowNull: false,
        type: Sequelize.DATE
      },
      updatedAt: {
        allowNull: false,
        type: Sequelize.DATE
      }
    });
  },
  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('change_subscribes');
  }
};