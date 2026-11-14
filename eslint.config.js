import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // loadtest/k6 runs inside k6 (its own globals: __ENV, __VU, open)
  { ignores: ['dist/', 'coverage/', 'logs/', 'node_modules/', 'ecosystem.config.cjs', 'loadtest/k6/', 'storage/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': ['error', { allow: ['error'] }],
    },
  },
  { files: ['scripts/**', 'test/**', 'loadtest/**'], rules: { 'no-console': 'off' } },
);
