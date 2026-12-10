module.exports = {
  root: true,
  env: { node: true, es2022: true },
  extends: ['eslint:recommended'],
  parserOptions: { ecmaVersion: 'latest', sourceType: 'commonjs' },
  rules: {
    'no-unused-vars': ['warn', { argsIgnorePattern: '^_|^next$' }],
    'no-console': 'off',
  },
  ignorePatterns: ['node_modules', 'uploads'],
};
