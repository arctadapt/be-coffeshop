'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class purchase_merchant extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      purchase_merchant.belongsToMany(models.master_raw_material, {
        through: models.purchase_merchant_item,
        as: 'materials',
        foreignKey: 'purchase_merchant_id',
        otherKey: 'raw_material_id'
      })
    }
  }
  purchase_merchant.init({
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
    modelName: 'purchase_merchant',
  });
  return purchase_merchant;
};
