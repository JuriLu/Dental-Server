import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

// The same class member order as the app (docs/INSTRUCTIONS.md §4.2 in the app repository).
const memberOrder = [
  'public-static-field',
  'protected-static-field',
  'private-static-field',
  'public-static-method',
  'protected-static-method',
  'private-static-method',
  ['public-instance-field', 'public-abstract-field'],
  ['protected-instance-field', 'protected-abstract-field'],
  'private-instance-field',
  'constructor',
  ['public-instance-get', 'public-instance-set'],
  ['public-instance-method', 'public-abstract-method'],
  ['protected-instance-get', 'protected-instance-set'],
  ['protected-instance-method', 'protected-abstract-method'],
  ['private-instance-get', 'private-instance-set'],
  'private-instance-method',
];

export default defineConfig([
  { ignores: ['dist/*', '*.js'] }, // the root .js files are the json-server mock
  {
    files: ['src/**/*.ts'],
    extends: [tseslint.configs.recommended],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      '@typescript-eslint/explicit-function-return-type': [
        'error',
        { allowExpressions: true, allowTypedFunctionExpressions: true, allowHigherOrderFunctions: true },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      // Leaving a field out with a rest pattern is not an unused variable.
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/explicit-member-accessibility': ['error', { accessibility: 'explicit' }],
      '@typescript-eslint/member-ordering': ['error', { default: memberOrder }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
]);
