/*
 * What a player of the newest Mabel can get of a plugin's newest release (docs/specs/site.md, SITE-53). A
 * Mabel installs the plugins it was built with. So the site lists each plugin's newest release, and says
 * at a game that the Mabel it offers can't bring that it needs the next one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { compareVersions } from './sdk.mjs';

/* the plugins the app keeps at this Mabel's pin on Windows (PLUGINS-102, `heldWithMabel`): those with a game on
 * the core's list of Windows programs. Read from that same file; tests/site-reach.test.ts holds the two together */
export const HELD_WITH_MABEL = new Set(
    JSON.parse(
        fs.readFileSync(
            path.resolve(
                import.meta.dirname,
                '../../packages/daemon/src/attach/windows-programs.json',
            ),
            'utf8',
        ),
    ).map(program => program.pluginId),
);

/* how the records write where a build runs: "(Linux x64)", or ", Windows (not run)" */
export const ON_LABEL = /(?: \((Linux|Windows) x64\)|, (Linux|Windows)(?: \(not run\))?)$/;
/* a Steam build's label ends in the game's own version: ", Windows 1.5.12620" */
const ON_WITH_VERSION = /, (Linux|Windows) \d[\d.]*$/;
export const systemOf = build => {
    const on = ON_LABEL.exec(build.label) ?? ON_WITH_VERSION.exec(build.label);
    return on?.[1] ?? on?.[2] ?? 'Linux';
};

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
export const NO_FEATURES = { yes: [], partial: {}, no: [] };

const degree = ({ yes, partial }, id) => (yes.includes(id) ? 2 : id in partial ? 1 : 0);

/** What of `builds` of a game needs the next Mabel: 'all', 'some', 'windows' (its Windows builds alone, the
 * others update by themselves), or '' for nothing. A plugin the app keeps at Mabel's pin on Windows never
 * updates by itself there: its Windows builds wait for the next Mabel, its others don't (SITE-68). */
export function needsNext(support, of, updatesSince = UPDATES_PLUGINS_SINCE) {
    if (!HELD_WITH_MABEL.has(of.plugin.id)) return needsNextOf(support, of, updatesSince);
    const windows = of.builds.filter(build => systemOf(build) === 'Windows');
    const others = of.builds.filter(build => systemOf(build) !== 'Windows');
    const onWindows = windows.length ? needsNextOf(support, { ...of, builds: windows }, null) : '';
    const elsewhere = others.length
        ? needsNextOf(support, { ...of, builds: others }, updatesSince)
        : '';
    if (!others.length || !onWindows) return others.length ? elsewhere : onWindows;
    /* Windows alone waits: Linux players get it by themselves, so the page must say which */
    if (!elsewhere) return 'windows';
    return elsewhere === 'all' && onWindows === 'all' ? 'all' : 'some';
}

function needsNextOf(support, { plugin, game, builds }, updatesSince) {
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
