'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class purchase_warehouse_item extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
    }
  }
  purchase_warehouse_item.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    raw_material_id: DataTypes.UUID,
    purchase_warehouse_id: DataTypes.UUID,
    qty: DataTypes.INTEGER
  }, {
    sequelize,
    modelName: 'purchase_warehouse_item',
  });
  return purchase_warehouse_item;
};