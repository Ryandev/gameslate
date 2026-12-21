/**
 * Stryker's settings for the nightly mutation run (docs/specs/mutation.md, #178). It runs in
 * GitHub Actions (`.github/workflows/mutation.yml`), not on a dev machine: 11 GB isn't enough,
 * and the last local run ended in a runaway watchdog (unattended-work.md).
 *
 * One scope per run, named by GAMESLATE_MUTATION_SCOPE: sdk, daemon or web. Each writes
 * `reports/mutation/<scope>/mutation.json` (the score check reads it) and `.html` (the artifact).
 */
import { SCOPES } from './tools/mutation-scopes.mjs';

const scope = process.env.GAMESLATE_MUTATION_SCOPE ?? '';
const dir = SCOPES[scope];
if (!dir) {
    throw new Error(
        `GAMESLATE_MUTATION_SCOPE must be one of ${Object.keys(SCOPES).join(', ')}, not "${scope}"`,
    );
}

export default {
    testRunner: 'vitest',
    /* only the scope's own tests (vitest.mutation.config.ts) */
    vitest: { configFile: 'vitest.mutation.config.ts' },
    mutate: [`${dir}/src/**/*.ts`, `${dir}/src/**/*.tsx`, `!${dir}/src/**/*.test.{ts,tsx}`],
    /* each mutant runs only the tests that cover it */
    coverageAnalysis: 'perTest',
    /* the last run's verdicts, restored by the workflow's cache: only changed code is re-run */
    incremental: true,
    incrementalFile: `reports/mutation/${scope}/incremental.json`,
    reporters: ['html', 'json', 'clear-text'],
    htmlReporter: { fileName: `reports/mutation/${scope}/mutation.html` },
    jsonReporter: { fileName: `reports/mutation/${scope}/mutation.json` },
    /* a loop a mutant makes endless ends here, not at the job's limit */
    timeoutMS: 10000,
    timeoutFactor: 2,
    concurrency: 2,
    tempDirName: '.stryker-tmp',
    cleanTempDir: true,
};
