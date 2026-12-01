const { Op } = require('sequelize');
const { conflict } = require('./masterData');

async function assertUnique(model, where, id, options = {}) {
  const query = id ? { ...where, id: { [Op.ne]: id } } : where;
  if (await model.findOne({ ...options, where: query })) throw conflict('Name already exists');
}
module.exports = { assertUnique };
