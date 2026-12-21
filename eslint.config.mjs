// Lint: `npm run lint` (also run in CI). Catches what no test run would: undefined names (a missing import after
// moving code), assignments to imports and constants, unreachable code and leftovers nobody uses.
import js from '@eslint/js';
import globals from 'globals';

export default [
  // generated files, vendored code and the native projects
  { ignores: ['dist/**', 'live/**', 'demo/**', 'vendor/**', 'mobile/android/**', 'mobile/ios/**', 'node_modules/**', 'tests/e2e/shots/**'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: 'module' },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  // the phone app, admin panel and dealer app run in the browser
  { files: ['*.js', 'src/**/*.js', 'admin/**/*.js', 'dealer/**/*.js', 'staff/**/*.js', 'mobile/bridge.js'], languageOptions: { globals: globals.browser } },
  // the API, scripts and tests run on Node
  { files: ['**/*.mjs'], languageOptions: { globals: globals.node } },
  // Vercel's edge middleware has process.env
  { files: ['middleware.js'], languageOptions: { globals: { process: 'readonly' } } },
  // the e2e scripts also run code inside the page
  { files: ['tests/e2e/**/*.mjs', 'tests/stress/**/*.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
