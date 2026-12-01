'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class purchase_warehouse extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      purchase_warehouse.belongsToMany(models.master_raw_material, {
        through: models.purchase_warehouse_item,
        as: 'materials',
        foreignKey: 'purchase_warehouse_id',
        otherKey: 'raw_material_id'
      })
    }
  }
  purchase_warehouse.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    merchant_id: DataTypes.UUID,
    desc: DataTypes.TEXT,
    status: DataTypes.ENUM("pending", "approved", "rejected"),
    created_by: DataTypes.UUID,
    approved_by: DataTypes.UUID,
    rejected_by: DataTypes.UUID,
    deletedAt: DataTypes.DATE
  }, {
    sequelize,
    modelName: 'purchase_warehouse',
  });
  return purchase_warehouse;
};