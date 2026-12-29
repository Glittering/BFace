// ESLint flat config（2026-12-30 加入；规则基线来自 @eslint/js recommended）
import js from '@eslint/js';
import globals from 'globals';

const common = {
  ...js.configs.recommended,
  languageOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
    globals: { ...globals.node, ...globals.browser },
  },
  rules: {
    ...js.configs.recommended.rules,
    // 标准约定：_ 前缀代表有意忽略（回调占位、未用参数）；catch 绑定不强制使用。
    'no-unused-vars': ['error', {
      args: 'after-used',
      argsIgnorePattern: '^_',
      varsIgnorePattern: '^_',
      caughtErrors: 'none',
      destructuredArrayIgnorePattern: '^_',
    }],
    // 空 catch 是“有意吞掉”的常见写法（配有上下文注释）；其余空块仍报错。
    'no-empty': ['error', { allowEmptyCatch: true }],
  },
};

export default [
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'build/**',
      'release/**',
      'coverage/**',
      'docs/**',
      'website/**',
      'websites/**',
      '.planning/**',
      'tmp/**',
    ],
  },
  common,
  {
    files: ['src/**/*.cjs', 'scripts/**/*.cjs', 'bin/**/*.cjs', 'e2e/**/*.cjs', 'tools/**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  {
    // preload 运行在渲染器（isolated world），既是 CommonJS 又有 browser globals
    files: ['src/preload/**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: ['tests/**/*.js', 'tests/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
  },
];
