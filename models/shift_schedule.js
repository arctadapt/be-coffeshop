'use strict';
const {
  Model
} = require('sequelize');
const { v4: uuidv4 } = require('uuid');

module.exports = (sequelize, DataTypes) => {
  class shift_schedule extends Model {
    /**
     * Helper method for defining associations.
     * This method is not a part of Sequelize lifecycle.
     * The `models/index` file will call this method automatically.
     */
    static associate(models) {
      // define association here
      shift_schedule.belongsTo(models.user, {
        foreignKey: 'user_id',
        as: 'user'
      }),
        shift_schedule.belongsTo(models.master_shift, {
          foreignKey: 'shift_id',
          as: 'shift'
        })
    }
  }
  shift_schedule.init({
    id: {
      allowNull: false,
      primaryKey: true,
      type: DataTypes.UUID,
      defaultValue: uuidv4
    },
    user_id: DataTypes.UUID,
    shift_id: DataTypes.UUID,
    unique_join: DataTypes.STRING,
  }, {
    sequelize,
    modelName: 'shift_schedule',
  });
  return shift_schedule;
};