require('dotenv').config();
process.env.NODE_ENV = 'test';
require('./guard').assertTestDatabase();
const { spawnSync } = require('child_process');
const result = spawnSync(process.execPath, [require.resolve('jest/bin/jest'), '--config', 'jest.integration.config.js', ...process.argv.slice(2)], { stdio: 'inherit', env: process.env });
process.exitCode = result.status ?? 1;
