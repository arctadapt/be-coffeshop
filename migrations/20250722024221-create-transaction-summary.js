'use strict';
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('transaction_summaries', {
      id: {
        allowNull: false,
        primaryKey: true,
        type: Sequelize.UUID,
      },
      merchant_id: {
        allowNull: false,
        type: Sequelize.UUID,
        references: {
          model: 'merchants',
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
      total_transaction: {
        allowNull: false,
        type: Sequelize.INTEGER
      },
      total_product: {
        allowNull: false,
        type: Sequelize.INTEGER
      },
      total_income: {
        allowNull: false,
        type: Sequelize.INTEGER
      },
      total_tax: {
        allowNull: false,
        type: Sequelize.INTEGER
      },
      total_discount: {
        allowNull: false,
        type: Sequelize.INTEGER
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
    await queryInterface.dropTable('transaction_summaries');
  }
};