'use strict';
const {
  Model
} = require('sequelize');
module.exports = (sequelize, DataTypes) => {
  class Subscribe extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
    }
  }
  Subscribe.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4
    },
    name: DataTypes.STRING,
    price: DataTypes.DOUBLE,
    duration_in_days: DataTypes.INTEGER,
    code_duration: DataTypes.STRING,
    summary: DataTypes.STRING,
    description: DataTypes.TEXT,
    image_path: DataTypes.STRING,
    merchant_limit: DataTypes.INTEGER,
    deletedAt: DataTypes.DATE
  }, {
    sequelize,
    modelName: 'subscribe',
    tableName: 'subscribes'
  });
  return Subscribe;
};