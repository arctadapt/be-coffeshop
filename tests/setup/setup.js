require('dotenv').config();
require('./guard').assertTestDatabase();
const db = require('../../models');
const { seedRoles, clearDatabase } = require('../helpers/database');

module.exports = async () => {
  console.log('GLOBAL SETUP: connect DB');
  await db.sequelize.authenticate();

  console.log('GLOBAL SETUP: clear DB');
  await clearDatabase()

  console.log('GLOBAL SETUP: seed roles');
  await seedRoles();

  console.log('GLOBAL SETUP: done!');
};
