'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class transaction_product extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      transaction_product.belongsToMany(models.addon, {
        through: models.transaction_product_addon,
        as: 'addons',
        foreignKey: 'transaction_product_id',
        otherKey: 'addon_id'
      })
    }
  }
  transaction_product.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    transaction_id: DataTypes.UUID,
    product_id: DataTypes.UUID,
    qty: DataTypes.INTEGER,
    subtotal: DataTypes.INTEGER
  }, {
    sequelize,
    modelName: 'transaction_product',
  });
  return transaction_product;
};