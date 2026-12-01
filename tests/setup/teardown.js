const db = require('../../models');

module.exports = async () => {
  console.log('GLOBAL TEARDOWN: done!');
  await db.sequelize.close();
};
