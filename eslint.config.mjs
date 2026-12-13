import { generateEslintConfig } from '@companion-module/tools/eslint/config.mjs'
import simpleImportSort from 'eslint-plugin-simple-import-sort'

const baseConfig = await generateEslintConfig({
	enableTypescript: true,
	ignores: ['jest.config.ts'],
	commonRules: {
		'no-console': 2,
	},
})

export default [
	...baseConfig,
	{
		files: ['scripts/dlive-simulator.mjs', 'scripts/simulator-smoke.mjs'],
		rules: {
			// The npm commands build the decoder before running. ESLint checks its source before a build.
			'n/no-missing-import': [
				'error',
				{ resolverConfig: { alias: { '../dist/MidiStreamDecoder.js$': '../src/MidiStreamDecoder.ts' } } },
			],
			'n/no-unpublished-import': 'off',
		},
	},
	{
		plugins: {
			'simple-import-sort': simpleImportSort,
		},
		rules: {
			'simple-import-sort/imports': 'error',
			'simple-import-sort/exports': 'error',
			'@typescript-eslint/no-explicit-any': 'error',
		},
	},
	{
		// Jest mock functions are safe to reference unbound, e.g. expect(mock.method)
		files: ['test/**/*.ts', '**/__tests__/**/*.ts'],
		rules: {
			'@typescript-eslint/unbound-method': 'off',
		},
	},
]
