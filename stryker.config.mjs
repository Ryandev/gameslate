/**
 * Stryker's settings for the nightly mutation run (docs/specs/mutation.md, #178). It runs in
 * GitHub Actions (`.github/workflows/mutation.yml`), not on a dev machine: 11 GB isn't enough,
 * and the last local run ended in a runaway watchdog (unattended-work.md).
 *
 * One part of one scope per run: GAMESLATE_MUTATION_SCOPE (sdk, daemon or web) and
 * GAMESLATE_MUTATION_PART (1 to that scope's PARTS). Each writes `mutation.json` (the score check
 * reads every part's) and `mutation.html` in `reports/mutation/<scope>-<part>/`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PARTS, SCOPES, partName, partOf } from './tools/mutation-scopes.mjs';

const scope = process.env.GAMESLATE_MUTATION_SCOPE ?? '';
const dir = SCOPES[scope];
if (!dir) {
    throw new Error(
        `GAMESLATE_MUTATION_SCOPE must be one of ${Object.keys(SCOPES).join(', ')}, not "${scope}"`,
    );
}
const parts = PARTS[scope];
const part = Number(process.env.GAMESLATE_MUTATION_PART);
if (!Number.isInteger(part) || part < 1 || part > parts) {
    throw new Error(`GAMESLATE_MUTATION_PART must be 1 to ${parts} for ${scope}`);
}
const reports = `reports/mutation/${partName(scope, part)}`;

const mutate = fs
    .readdirSync(`${dir}/src`, { recursive: true, encoding: 'utf8' })
    .map(file => path.posix.join(dir, 'src', file))
    .filter(file => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .filter(file => partOf(file, parts) === part)
    .sort();

export default {
    testRunner: 'vitest',
    /* only the scope's own tests (vitest.mutation.config.ts), in child processes as `yarn test`
     * runs them: Stryker's default, threads, has a smaller stack, and a test that overflows a
     * sandbox's stack then meets another error */
    vitest: { configFile: 'vitest.mutation.config.ts', pool: 'forks' },
    mutate,
    /* `// @ts-nocheck` goes into the sources, since a test compiles the sdk and rewritten code
     * doesn't type-check; not into the tests, whose lines it would move, nor the plugin template,
     * whose own lint, which a test runs, refuses the comment */
    disableTypeChecks: 'packages/*/src/**/!(*.test).{ts,tsx}',
    /* each mutant runs only the tests that cover it */
    coverageAnalysis: 'perTest',
    /* code that runs once, as its file loads (a schema, a table), belongs to no test, so a mutant
     * there would run every test: 3,012 of the web's 40,087 were three quarters of its time (run
     * 52493607037). They are reported as ignored and don't count in the score */
    ignoreStatic: true,
    /* the last run's verdicts, restored by the workflow's cache: only changed code is re-run */
    incremental: true,
    incrementalFile: `${reports}/incremental.json`,
    /* a full run (Sunday's, or by hand) reuses none of them, and saves its own (MUTATION-12) */
    force: process.env.GAMESLATE_MUTATION_FORCE === 'true',
    reporters: ['html', 'json', 'clear-text'],
    /* the report names the survivors; the log needs only the score */
    clearTextReporter: { logTests: false, reportMutants: false },
    htmlReporter: { fileName: `${reports}/mutation.html` },
    jsonReporter: { fileName: `${reports}/mutation.json` },
    /* the web's first plain run took 3 to 5 minutes, and Stryker's own limit is 5 */
    dryRunTimeoutMinutes: 20,
    /* a loop a mutant makes endless ends here, not at the job's limit */
    timeoutMS: 10000,
    timeoutFactor: 2,
    /* the runner's cores */
    concurrency: 4,
    tempDirName: '.stryker-tmp',
    cleanTempDir: true,
};
