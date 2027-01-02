/**
 * Which sdk files a plugin's bundle can reach, as the lint scope for two rules that otherwise fail
 * only in CI (docs/specs/sdk-reach-lint.md, SDKREACH-01 to 03): no `debug` import, and no spread
 * of a call's arguments. `tests/sdk-reach-lint.test.ts` walks the entries' imports (the walk of
 * DEMO-20, `tests/node-free.test.ts`) and fails when this scope misses a file they reach, so a
 * file added under host/ that the extraction core starts to import is caught there.
 */

const SRC = 'packages/sdk/src';

/* what a plugin or the browser demo imports: `@mabelguide/sdk`, `/plugin` and `/assets-core` */
export const SDK_REACH_ENTRIES = [
    `${SRC}/index.ts`,
    `${SRC}/plugin/index.ts`,
    `${SRC}/host/assets-core.ts`,
];

const NOT_CODE = ['**/*.test.ts', '**/*.test.tsx'];

/* host/ files the extraction core reaches (everything else in host/ is Node's side); the test
 * checks this list against the walk */
export const HOST_FILES_REACHED = [
    'asset-held',
    'asset-order',
    'asset-sandbox-core',
    'asset-store',
    'asset-writer',
    'asset-writer-files',
    'assets-core',
    'extract-to-store',
    'guest-command-line',
    'guest-growth',
    'guest-throws',
    'guest-wasm',
    'late-polls',
    'live-sandbox-core',
    'no-modules',
    'checked-state',
    'described-text',
    'load-watch',
    'log-line',
    'null-position',
    'plugin-limits',
    'quickjs-guest-core',
    'read-budget',
    'restart-budget',
    'sandbox-limits',
    'sandbox-memory',
    'sandbox-options',
    'sandbox-problems',
    'slow-polls',
    'views-cache',
    'views-output',
    'wasm-core',
].map(name => `${SRC}/host/${name}.ts`);

/* the debug rule: all of the sdk but host/, plus the host files the core reaches */
export const DEBUG_SCOPE = [
    { files: [`${SRC}/**`], ignores: [...NOT_CODE, `${SRC}/host/**`] },
    { files: HOST_FILES_REACHED, ignores: NOT_CODE },
];

/* the spread rule: what the build ships to every plugin; host/ runs in Node and testing/ in tests
 * (packages/sdk/src/host/spread-limit.test.ts reads the same set) */
export const SPREAD_SCOPE = {
    files: [`${SRC}/**`],
    ignores: [...NOT_CODE, `${SRC}/host/**`, `${SRC}/testing/**`],
};
