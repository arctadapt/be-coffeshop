// Initial correctness-focused lint baseline. Expand rules incrementally after installation.
export default [
  { ignores: ['node_modules/**', 'public/**', 'docs/**', 'coverage/**', 'web/dist/**', 'web/test-results/**', 'web/playwright-report/**'] },
  {
    files: ['**/*.js', '**/*.cjs', '**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'commonjs' },
    rules: {
      'no-dupe-keys': 'error',
      'no-dupe-args': 'error',
      'no-unreachable': 'error',
      'no-func-assign': 'error',
      'no-self-assign': 'error',
      'no-duplicate-case': 'error',
    },
  },
  { files: ['**/*.mjs'], languageOptions: { sourceType: 'module' } },
];
