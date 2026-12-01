const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const root = join(__dirname, '../..');
const excluded = new Set(['node_modules', '.git', 'public', 'docs', 'coverage', 'dist', 'test-results', 'playwright-report', '.vercel']);
function* scripts(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory() && !excluded.has(entry.name)) yield* scripts(file);
    else if (entry.isFile() && /\.(?:js|cjs|mjs)$/.test(entry.name)) yield file;
  }
}
let total = 0, failures = 0;
for (const file of scripts(root)) {
  total++;
  const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (result.status !== 0) failures++;
}
console.log(`Syntax: ${total - failures}/${total} passed`);
process.exitCode = failures ? 1 : 0;
