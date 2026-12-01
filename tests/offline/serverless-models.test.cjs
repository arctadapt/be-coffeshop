const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
test('serverless model registry includes every model factory and explicit PostgreSQL dialect', () => {
  const dir = path.resolve(__dirname, '../../models');
  const index = fs.readFileSync(path.join(dir, 'index.js'), 'utf8');
  const expected = fs.readdirSync(dir).filter(name => name.endsWith('.js') && name !== 'index.js').map(name => name.slice(0, -3)).sort();
  const registered = [...index.matchAll(/require\('\.[/]([^']+)'\)/g)].map(match => match[1]).sort();
  assert.deepEqual(registered, expected);
  assert.match(index, /require\('pg'\)/);
  assert.match(index, /dialectModule: pg/);
});
