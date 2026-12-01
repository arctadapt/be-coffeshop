const bcryptjs = require('bcryptjs');
const { v4 } = require('uuid');
module.exports = {
  async up(queryInterface) {
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (!password || password.length < 12) throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters');
    const email = process.env.SEED_ADMIN_EMAIL || 'admin@example.com';
    const hash = await bcryptjs.hash(password, 10);
    await queryInterface.sequelize.transaction(async transaction => {
      const [roles] = await queryInterface.sequelize.query("SELECT id FROM roles WHERE role_name = 'Super Admin' LIMIT 1 FOR UPDATE", { transaction });
      if (!roles.length) throw new Error('Super Admin role is not configured');
      const [existing] = await queryInterface.sequelize.query('SELECT id FROM users WHERE email = :email OR "userName" = :name', { replacements: { email, name: 'admin' }, transaction });
      if (existing.length) throw new Error('Admin account already exists; refusing to modify an existing account');
      const id = v4(), now = new Date();
      await queryInterface.bulkInsert('users', [{ id, userName: 'admin', firstName: 'Admin', lastName: 'Admin', email, password: hash, createdAt: now, updatedAt: now }], { transaction });
      await queryInterface.bulkInsert('role_users', [{ id: v4(), user_id: id, role_id: roles[0].id, createdAt: now, updatedAt: now }], { transaction });
    });
  },
  // Do not delete a potentially operational admin or its linked data automatically.
  async down() { throw new Error('Automatic Super Admin rollback is disabled; review the account manually'); },
};
