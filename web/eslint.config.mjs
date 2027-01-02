/*
 *	The style and mistake checks for the browser version and the website:
 *	`npm run lint`. The Python package has the same in pyproject.toml (ruff).
 */

import js from '@eslint/js';
import globals from 'globals';

export default [
	{ignores: ['dist/**', 'dist-extension/**', 'node_modules/**']},
	js.configs.recommended,
	{
		languageOptions: {ecmaVersion: 2025, sourceType: 'module', globals: {...globals.browser, ...globals.webextensions, ...globals.node}},
		rules: {
			// A function with more than ten ways through it is hard to test: split it.
			complexity: ['error', 10],
			eqeqeq: 'error',
			'no-var': 'error',
			'prefer-const': 'error',
			'no-unused-vars': ['error', {argsIgnorePattern: '^_', varsIgnorePattern: '^_'}],
		},
	},
];
