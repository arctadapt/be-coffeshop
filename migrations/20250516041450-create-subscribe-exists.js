'use strict';
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('subscribe_exists', {
      id: {
        allowNull: false,
        primaryKey: true,
        type: Sequelize.UUID,
      },
      subscribe_id: {
        type: Sequelize.UUID,
        allowNull: false,
        references: {
          model: 'subscribes',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE'
      },
      start_date: {
        type: Sequelize.DATE,
        allowNull: false
      },
      end_date: {
        type: Sequelize.DATE,
        allowNull: false
      },
      order_id: {
        type: Sequelize.STRING,
        allowNull: false
      },
      payment_type: {
        type: Sequelize.STRING,
        allowNull: true,
      },
      transaction_status: {
        type: Sequelize.STRING,
        allowNull: false, 
      },
      gross_amount: {
        type: Sequelize.INTEGER,
        allowNull: false,
      },
      snap_token: {
        type: Sequelize.STRING,
        allowNull: true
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
    await queryInterface.dropTable('subscribe_exists');
  }
};