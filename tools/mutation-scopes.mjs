/**
 * What the nightly mutation run mutates (docs/specs/mutation.md): its scopes, each a package, and
 * the file holding their score floors. Kept apart from mutation-floor.mjs, a script, so the
 * Stryker and Vitest configs can import it.
 */
export const FLOOR_FILE = 'mutation-score-floor.json';
export const SCOPES = {
    sdk: 'packages/sdk',
    daemon: 'packages/daemon',
    web: 'packages/web',
};
