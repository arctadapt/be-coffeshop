'use strict';
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('transactions', {
      id: {
        allowNull: false,
        primaryKey: true,
        type: Sequelize.UUID
      },
      merchant_id: {
        allowNull: false,
        type: Sequelize.UUID,
        references: {
          model: 'merchants',
          key: 'id',
        },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      status_payment: {
        allowNull: false,
        type: Sequelize.ENUM("pending", "settlement", "failure"),
      },
      payment_type: {
        allowNull: false,
        type: Sequelize.ENUM('cod', 'cash', 'credit_card', 'debit_card', 'e_wallet'),
      },
      payment_amount: {
        allowNull: true,
        type: Sequelize.INTEGER,
      },
      return_amount: {
        allowNull: true,
        type: Sequelize.INTEGER,
      },
      subtotal: {
        allowNull: true,
        type: Sequelize.INTEGER,
      },
      total_tax: {
        allowNull: true,
        type: Sequelize.INTEGER
      },
      total_discount: {
        allowNull: true,
        type: Sequelize.INTEGER
      },
      total: {
        allowNull: true,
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
    await queryInterface.dropTable('transactions');
  }
};