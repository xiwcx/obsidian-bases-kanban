import css from '@eslint/css';
import tsparser from '@typescript-eslint/parser';
import tseslint from '@typescript-eslint/eslint-plugin';
import { defineConfig } from 'eslint/config';
import obsidianmd from 'eslint-plugin-obsidianmd';

export default defineConfig([
	...obsidianmd.configs.recommended,

	{
		files: ['**/*.css'],
		plugins: { css },
		language: 'css/css',
		rules: {
			'css/selector-complexity': ['error', { disallowPseudoClasses: ['has'] }],
		},
	},

	{
		files: ['**/*.ts'],
		plugins: {
			'@typescript-eslint': tseslint,
		},
		languageOptions: {
			parser: tsparser,
			parserOptions: {
				project: './tsconfig.json',
			},
			globals: {
				console: 'readonly',
				document: 'readonly',
				setTimeout: 'readonly',
				clearTimeout: 'readonly',
				requestAnimationFrame: 'readonly',
			},
		},
		rules: {
			'@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
			'max-depth': ['warn', 3],
		},
	},

	{
		files: ['scripts/**/*.mjs'],
		languageOptions: {
			globals: { process: 'readonly', console: 'readonly' },
		},
		rules: {
			'obsidianmd/no-nodejs-modules': 'off',
			'obsidianmd/rule-custom-message': 'off',
		},
	},

	{
		files: ['e2e/**/*.ts', 'e2e/**/*.mts'],
		languageOptions: {
			parser: tsparser,
			parserOptions: { project: './e2e/tsconfig.json' },
			globals: {
				process: 'readonly',
				console: 'readonly',
				describe: 'readonly',
				before: 'readonly',
				beforeEach: 'readonly',
				it: 'readonly',
				WebdriverIO: 'readonly',
			},
		},
		rules: {
			'obsidianmd/no-nodejs-modules': 'off',
			'obsidianmd/rule-custom-message': 'off',
		},
	},

	{
		ignores: [
			'dist/**',
			'node_modules/**',
			'tests/**',
			'.claude/**',
			'.obsidian-cache/**',
			'e2e-results/**',
			'esbuild.config.mjs',
		],
	},
]);
