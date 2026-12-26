/**
 * The checks that run as a script of their own, not as a function of ui-check-demo.mjs's browsers
 * (DEMO-58): each draws the real components to markup and measures them in the built stylesheet,
 * so it needs no game's demo, only `yarn build:web` first (the run's build does it). ui-check-demo.mjs
 * runs each after the games and fails the run on one that exits non-zero.
 * tests/ui-check-standalone.test.ts fails on a script of this kind that is not listed here.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const STANDALONE_CHECKS = ['ui-check-map-bars.mjs', 'ui-check-pad-phone.mjs'];

/** A check script that runs itself on load (`await main();`, `void main();`, `main().catch(...)` at its top level), not a library. */
export const runsItself = source => /^(?:await |void )?main\(\)(?:\.catch\(|;?\s*$)/m.test(source);

/** Runs each listed script; returns one failure line for each that did not exit 0. */
export function runStandaloneChecks(checks = STANDALONE_CHECKS) {
    const failures = [];
    for (const file of checks) {
        const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', file)], {
            cwd: ROOT,
            stdio: 'inherit',
        });
        if (r.status !== 0) failures.push(`${file} exited ${r.status ?? r.signal}`);
    }
    return failures;
}
