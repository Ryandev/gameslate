/*
 * What a player of the newest Mabel can get of a plugin's newest release (docs/specs/site.md, SITE-53). A
 * Mabel installs the plugins it was built with. So the site lists each plugin's newest release, and says
 * at a game that the Mabel it offers can't bring that it needs the next one.
 */
import { compareVersions } from './sdk.mjs';

/** The first Mabel that brings our plugins' newer releases by itself (#1434), as "2.7.0"; null while none
 * does. Set it in the change that builds that: tests/site-reach.test.ts fails once the app does and this is null. */
export const UPDATES_PLUGINS_SINCE = '2.7.0';

const atLeast = (version, least) => compareVersions(version, least) >= 0;

/* whether the Mabel on offer ends up with this release: it brings it, or updates to it by itself. Data that
 * is one release's own (the file kept here) lists only what that release brings */
function getsIt({ release, sdk, brings }, plugin, updatesSince) {
    if (!brings) return true;
    const brought = brings.find(p => p.id === plugin.id);
    if (!brought) return false;
    if (atLeast(brought.version, plugin.version)) return true;
    return (
        updatesSince !== null &&
        atLeast(release.slice(1), updatesSince) &&
        (!plugin.minSdk || atLeast(sdk, plugin.minSdk))
    );
}

/* a game a release listed with no `features` (an older list) brought none (SITE-60) */
const NO_FEATURES = { yes: [], partial: {}, no: [] };

const degree = ({ yes, partial }, id) => (yes.includes(id) ? 2 : id in partial ? 1 : 0);

/** What of `builds` of a game needs the next Mabel: 'all', 'some', or '' for nothing. */
export function needsNext(support, { plugin, game, builds }, updatesSince = UPDATES_PLUGINS_SINCE) {
    if (getsIt(support, plugin, updatesSince)) return '';
    const had = support.brings
        .find(p => p.id === plugin.id)
        ?.games.find(g => g.gameId === game.gameId);
    const known = builds.filter(b => had?.builds.some(h => h.id === b.id));
    if (!had || known.length === 0) return 'all';
    const { features } = game;
    const better = [...features.yes, ...Object.keys(features.partial)].some(
        id => degree(features, id) > degree(had.features ?? NO_FEATURES, id),
    );
    return better || known.length < builds.length ? 'some' : '';
}
