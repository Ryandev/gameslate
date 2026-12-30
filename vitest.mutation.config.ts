import { configDefaults, defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';
import { SCOPES } from './tools/mutation-scopes.mjs';

/*
 * The root vitest config with every test outside one package left out, for the nightly mutation
 * run (stryker.config.mjs, docs/specs/mutation.md): its dry run needs a green suite, and the whole
 * repo's holds tests that read the machine, not the mutant. GAMESLATE_MUTATION_SCOPE names the
 * package.
 */
const scope = process.env.GAMESLATE_MUTATION_SCOPE ?? '';
const dir = SCOPES[scope];
if (!dir)
    throw new Error(`GAMESLATE_MUTATION_SCOPE "${scope}" is not one of ${Object.keys(SCOPES)}`);

const others = ['packages/sources', 'packages/drive', ...Object.values(SCOPES)].filter(
    other => other !== dir,
);

/*
 * The test files that can't pass on code Stryker has rewritten, each with why (MUTATION-09). They
 * still run in every `yarn test`; a mutant only they would notice shows as a survivor.
 */
const LEFT_OUT = [
    /* it builds a plugin with the sdk bundled in, and the build refuses a call with an unknown
     * number of arguments: Stryker's own counting code, at the top of every sdk file, has one */
    'packages/sdk/src/host/template.test.ts',
    /* the same: its plugin is built from the sdk before its tests */
    'packages/sdk/src/host/wasm-plugin.test.ts',
];

export default mergeConfig(
    base,
    defineConfig({
        test: {
            /* a test that reads a source as text reads ours, not Stryker's copy (MUTATION-11) */
            setupFiles: ['tests/mutation-originals-setup.ts'],
            exclude: [
                ...configDefaults.exclude,
                'tests/**',
                ...others.map(other => `${other}/**`),
                ...LEFT_OUT,
            ],
        },
    }),
);
