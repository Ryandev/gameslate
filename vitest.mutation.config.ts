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
export default mergeConfig(
    base,
    defineConfig({
        test: {
            exclude: [...configDefaults.exclude, 'tests/**', ...others.map(other => `${other}/**`)],
        },
    }),
);
