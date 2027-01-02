/*
 * The repo's ESLint config with no type information for `.ts` and `.tsx`, for the lint
 * check-and-commit runs here before a remote check (REMOTE-49): type-aware linting of a few files
 * starts a TypeScript service and took four times as long. Only rules that need types are lost
 * (the `no-unsafe-*`, `no-floating-promises` family); the PC's check runs them.
 *
 * The same file is the core's `tools/eslint-untyped.config.mjs` and the plugin template's.
 */
import tseslint from 'typescript-eslint';
import base from '../eslint.config.mjs';

export default [
    ...base,
    { files: ['**/*.ts', '**/*.tsx'], ...tseslint.configs.disableTypeChecked },
];
