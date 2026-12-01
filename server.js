require('dotenv').config();
const { validateEnv } = require('./utils/validateEnv');
const port = process.env.PORT || 3001;

(async () => {
  try {
    validateEnv();
    const app = require('./app');
    const { sequelize } = require('./models');

    await sequelize.authenticate();
    console.log('Database connected!');

    app.listen(port, () => {
      console.log(`Server listening on port ${port}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error.name === 'Error' && error.message.startsWith('Invalid environment configuration') ? error.message : 'Startup failed');
    process.exit(1);
  }
})();
