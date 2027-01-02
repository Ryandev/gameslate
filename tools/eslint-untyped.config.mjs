/*
 * The repo's ESLint config with no type information for `.ts` and `.tsx`, for the lint
 * check-and-commit runs here before a remote check (REMOTE-49): type-aware linting of a few files
 * starts a TypeScript service and took four times as long. Only rules that need types are lost
 * (the `no-unsafe-*`, `no-floating-promises` family, and the repo's own `mabel/no-ignored-result`, which
 * stops ESLint when it has no types); the PC's check runs them. A disable comment for one of them is
 * not reported unused here: this run cannot tell.
 *
 * The same file is the core's `tools/eslint-untyped.config.mjs` and the plugin template's.
 */
import tseslint from 'typescript-eslint';
import base from '../eslint.config.mjs';

/* The template's config has no `mabel` plugin: naming a rule of an unknown plugin is an error. */
const hasMabel = base.some(entry => entry.plugins !== undefined && 'mabel' in entry.plugins);

export default [
    ...base,
    { files: ['**/*.ts', '**/*.tsx'], ...tseslint.configs.disableTypeChecked },
    {
        files: ['**/*.ts', '**/*.tsx'],
        rules: hasMabel ? { 'mabel/no-ignored-result': 'off' } : {},
        linterOptions: { reportUnusedDisableDirectives: 'off' },
    },
];
