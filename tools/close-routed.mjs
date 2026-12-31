/*
 * Closes a page or a context some of whose requests a route handler passes on with `route.fetch()`.
 * The app polls, so one is often in flight at the end of a check: closing then fails that fetch
 * ("Request context disposed") in a handler nobody awaits, which kills the whole demo. It did on
 * 2026-12-14 and again, in another check, in a deploy's verify on 2026-12-23.
 * A context takes off only the routes set on itself, so each of its pages takes off its own first: the
 * ring check's route is on its page, and its fetch failed a release's whole demo on 2026-12-31.
 * tests/close-routed.test.ts holds every check that fetches in a route to this.
 */
export async function closeRouted(target) {
    const pages = typeof target.pages === 'function' ? target.pages() : [];
    for (const one of [...pages, target]) await one.unrouteAll({ behavior: 'ignoreErrors' });
    await target.close();
}
