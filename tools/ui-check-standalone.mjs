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

export const STANDALONE_CHECKS = [
    'ui-check-actor-tiles.mjs',
    'ui-check-consent-reach.mjs',
    'ui-check-dropped-by.mjs',
    'ui-check-floor-tags.mjs',
    'ui-check-goal-pins.mjs',
    'ui-check-whole-map.mjs',
    'ui-check-way-back.mjs',
    'ui-check-exit-names.mjs',
    'ui-check-flat-sheet.mjs',
    'ui-check-map-opening.mjs',
    'ui-check-manual.mjs',
    'ui-check-map-bars.mjs',
    'ui-check-map-crossfade.mjs',
    'ui-check-map-group.mjs',
    'ui-check-map-lit-end.mjs',
    'ui-check-map-3d-turn.mjs',
    'ui-check-map-turn-spot.mjs',
    'ui-check-map-tabs.mjs',
    'ui-check-next-mark.mjs',
    'ui-check-number-squares.mjs',
    'ui-check-pad-phone.mjs',
    'ui-check-place-plate.mjs',
    'ui-check-row-pins.mjs',
    'ui-check-ask-hidden.mjs',
    'ui-check-settings-list.mjs',
    'ui-check-now-card.mjs',
    'ui-check-header-signs.mjs',
    'ui-check-help.mjs',
    'ui-check-update-notes.mjs',
    'ui-check-settings-shell.mjs',
    'ui-check-settings-popup.mjs',
    'ui-check-missions-pictures.mjs',
    'ui-check-missions-taps.mjs',
    'ui-check-tile-tick.mjs',
    'ui-check-tile-names.mjs',
    'ui-check-connect.mjs',
    'ui-check-add-address.mjs',
    'ui-check-build-question.mjs',
    'ui-check-read-question.mjs',
    'ui-check-settings-plugins.mjs',
    'ui-check-settings-needs-you.mjs',
];

/**
 * A check script that runs itself on load (`await main();`, `void main();`, `main().catch(...)`,
 * `.then(`, `.finally(` at its top level, a trailing `// note` allowed) or ends in a top-level
 * `process.exit(...)`, not a library.
 */
export const runsItself = source =>
    /^(?:await |void )?main\(\)(?:\.(?:catch|then|finally)\(|;?\s*(?:\/\/.*)?$)/m.test(source) ||
    /^process\.exit\(/m.test(source);

/**
 * What the full demo adds from the standalone checks (DEMO-63): nothing with a game subset
 * (MABEL_DEMO_GAMES is not the gate), else each failing script's line.
 */
export function standaloneFailures(env = process.env, run = runStandaloneChecks) {
    return env.MABEL_DEMO_GAMES ? [] : run();
}

/* a check measures a few pages in Chromium: minutes at most, so a longer one is hung */
export const STANDALONE_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * Runs each listed script (from `dir`, `tools/` unless a test says otherwise); returns one
 * failure line for each that did not exit 0 or ran past `timeoutMs` (DEMO-60).
 */
export function runStandaloneChecks(
    checks = STANDALONE_CHECKS,
    { dir = path.join(ROOT, 'tools'), timeoutMs = STANDALONE_TIMEOUT_MS } = {},
) {
    const failures = [];
    for (const file of checks) {
        const r = spawnSync(process.execPath, [path.join(dir, file)], {
            cwd: ROOT,
            stdio: 'inherit',
            timeout: timeoutMs,
            killSignal: 'SIGKILL',
        });
        if (r.error?.code === 'ETIMEDOUT') failures.push(`${file} timed out after ${timeoutMs} ms`);
        else if (r.status !== 0) failures.push(`${file} exited ${r.status ?? r.signal}`);
    }
    return failures;
}
