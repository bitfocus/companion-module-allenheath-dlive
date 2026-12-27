import { createDefaultPreset } from 'ts-jest'

/** @type {require("ts-jest").JestConfigWithTsJest} */
export default {
	preset: 'ts-jest',
	testEnvironment: 'node',
	modulePathIgnorePatterns: ['<rootDir>/dist/', '<rootDir>/pkg/'],
	coverageDirectory: 'coverage',
	coverageReporters: ['json'],
	transform: {
		...createDefaultPreset({ tsconfig: { module: 'CommonJS', moduleResolution: 'Node' } }).transform,
	},
	moduleNameMapper: {
		// Map JS imports to TS, e.g. "../foo.js" maps to "../foo"
		'^(\\.{1,2}/.*)\\.js$': '$1',
	},
}
