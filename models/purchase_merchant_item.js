'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class purchase_merchant_item extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
    }
  }
  purchase_merchant_item.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    raw_material_id: DataTypes.UUID,
    purchase_merchant_id: DataTypes.UUID,
    qty: DataTypes.INTEGER
  }, {
    sequelize,
    modelName: 'purchase_merchant_item',
  });
  return purchase_merchant_item;
};
