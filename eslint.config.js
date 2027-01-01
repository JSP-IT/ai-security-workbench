import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'playwright-report/', 'test-results/', 'dist/'] },
  js.configs.recommended,
  { files: ['**/*.mjs', '*.js', 'tests/**/*.js'], languageOptions: { globals: globals.node } },
  { files: ['tests/**/*.spec.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    files: ['site/js/*.js'],
    languageOptions: { sourceType: 'script', globals: globals.browser },
    rules: {
      'no-restricted-properties': ['error', { property: 'innerHTML', message: 'Texts go in with textContent.' }, { property: 'outerHTML', message: 'Texts go in with textContent.' }],
    },
  },
  { files: ['site/js/page.js'], languageOptions: { globals: { Preferences: 'readonly', FINNISH: 'readonly', Figures: 'readonly' } } },
  { files: ['site/js/preferences.js', 'site/js/fi.js', 'site/js/figures.js'], rules: { 'no-unused-vars': 'off' } },
];
