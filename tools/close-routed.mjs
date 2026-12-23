/*
 * Closes a page or a context some of whose requests a route handler passes on with `route.fetch()`.
 * The app polls, so one is often in flight at the end of a check: closing then fails that fetch
 * ("Request context disposed") in a handler nobody awaits, which kills the whole demo. It did on
 * 2026-12-14 and again, in another check, in a deploy's verify on 2026-12-23.
 * tests/close-routed.test.ts holds every check that fetches in a route to this.
 */
export async function closeRouted(target) {
    await target.unrouteAll({ behavior: 'ignoreErrors' });
    await target.close();
}
