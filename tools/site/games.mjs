/*
 * The site's games (docs/specs/site.md, SITE-10, 11, 24): which are listed, under which system, with
 * how many stars, and what was checked, all from the plugins' support data by the sdk's own rules. The
 * one table kept by hand is what no record says yet: the system a plugin's games are for, what they
 * run in, and where to get that. A record's own name for a game wins over it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { NO_FEATURES, ON_LABEL, needsNext, systemOf } from './reach.mjs';
import { FEATURE_LIST, supportGroups, supportStars, worksWhere } from './sdk.mjs';

const DAEMON = path.resolve(import.meta.dirname, '../../packages/daemon/src');
const json = file => JSON.parse(fs.readFileSync(path.join(DAEMON, file), 'utf8'));
/* every build of the pinned plugins' manifests, by its id: the program's name says its system. A plugin's
 * own newest release brings its programs with it (SITE-52) */
const MAIN_MANIFEST_BUILDS = new Map(
    Object.values(json('install/known-plugins.json').plugins).flatMap(p =>
        p.manifest.games.flatMap(g => (g.builds ?? []).map(b => [b.id, b])),
    ),
);
/* the core's own list of the PC programs it reads on Windows */
const WINDOWS_BUILDS = new Set(json('attach/windows-programs.json').map(p => p.buildId));
/* the one console whose emulators the app reads on Windows, while it reads any (SITE-11) */
const WINDOWS_CONSOLE = 'PlayStation';

const EMULATORS = {
    RetroArch: { emulator: true, links: [['Get RetroArch', 'https://www.retroarch.com/']] },
    RPCS3: { emulator: true, links: [['Get RPCS3', 'https://rpcs3.net/']] },
    'Xenia Canary': {
        emulator: true,
        links: [['Get Xenia Canary', 'https://github.com/xenia-canary/xenia-canary']],
    },
};
const PORTS = {
    'Ship of Harkinian': [['Get Ship of Harkinian', 'https://www.shipofharkinian.com/']],
    '2 Ship 2 Harkinian': [
        ['Get 2 Ship 2 Harkinian', 'https://github.com/2ship2harkinian/2ship2harkinian'],
    ],
    Dusklight: [['Get Dusklight', 'https://github.com/TwilitRealm/dusklight']],
    'dsda-doom': [['Get dsda-doom', 'https://github.com/dsda-org/dsda-doom']],
    'Perfect Dark PC port': [
        ['Get the PC port', 'https://github.com/perfect-dark-pc-port/perfect_dark'],
    ],
    'TimeSplitters 2 Redux': [
        ['Homefront: The Revolution on Steam', 'https://store.steampowered.com/app/223100/'],
        ['Get TS2 Redux', 'https://github.com/HFTSRedux/TS2Redux/releases/latest'],
    ],
};

/** The systems, in the page's order. */
export const SYSTEMS = [
    'PC',
    'Nintendo 64',
    'PlayStation',
    'Super Nintendo',
    'GameCube',
    'Dreamcast',
    'PlayStation 3',
    'Xbox 360',
];

/* a plugin's games: the system, and what they run in */
const PLUGIN_SYSTEM = {
    n64: ['Nintendo 64', 'RetroArch'],
    ps1: ['PlayStation', 'RetroArch'],
    snes: ['Super Nintendo', 'RetroArch'],
    gamecube: ['GameCube', 'RetroArch'],
    dreamcast: ['Dreamcast', 'RetroArch'],
    ps3: ['PlayStation 3', 'RPCS3'],
    xbox360: ['Xbox 360', 'Xenia Canary'],
};
/* a PC game: the port it is read from, its name on the list where that is the port's, and the console
 * its own disc or cartridge is for where the plugin reads that too */
const NINTENDO_64 = PLUGIN_SYSTEM.n64;
const PC_GAME = {
    doom: { runsIn: 'dsda-doom', title: 'Doom' },
    'perfect-dark': { runsIn: 'Perfect Dark PC port' },
    'timesplitters-2': { runsIn: 'TimeSplitters 2 Redux' },
    'ship-of-harkinian': {
        runsIn: 'Ship of Harkinian',
        title: 'Ship of Harkinian',
        console: NINTENDO_64,
    },
    '2ship2harkinian': {
        runsIn: '2 Ship 2 Harkinian',
        title: '2 Ship 2 Harkinian',
        console: NINTENDO_64,
    },
    'twilight-princess': {
        runsIn: 'Dusklight',
        title: 'Dusklight',
        console: PLUGIN_SYSTEM.gamecube,
    },
    blasphemous: {
        runsIn: 'Steam',
        links: [['Blasphemous on Steam', 'https://store.steampowered.com/app/774361/']],
    },
    'hollow-knight': {
        runsIn: 'Steam',
        links: [['Hollow Knight on Steam', 'https://store.steampowered.com/app/367520/']],
    },
};

/* an address's own words for a link: the core's tables', then what the Mabel on offer brings. A plugin's
 * release can name one of these, never another address or other words (SITE-56) */
const OWN_LINKS = [
    ...Object.values(EMULATORS).map(e => e.links),
    ...Object.values(PORTS),
    ...Object.values(PC_GAME).map(g => g.links ?? []),
].flat();
function linksOf(support, game) {
    const brought = (support.brings ?? support.plugins)
        .flatMap(p => p.games.flatMap(g => g.links ?? []))
        .map(l => [l.label, l.url]);
    const known = [...OWN_LINKS, ...brought];
    return (game.links ?? []).flatMap(({ url }) => {
        const own = known.find(([, at]) => at === url);
        return own ? [own] : [];
    });
}

/* What each `verification` says, in the player's words (memory-offsets.md, "What each verification
 * label means"): played by a person, or run and checked against the screen by an agent. */
const TESTED = {
    live_played: ['ok', 'Human tested'],
    live_route: ['ok', 'AI tested'],
    tas_verified: ['mid', 'AI tested, in part'],
    shared_save: ['mid', 'AI tested, in part'],
    attract_only: ['mid', 'AI tested, in part'],
    unit_only: ['off', 'Untested'],
};
/** The verifications that mean a run of the build was checked against its screen: what a Windows mark
 * rests on. Every game of a plugin is on the list, checked or not (SITE-10). */
export const CHECKED_ON_SCREEN = ['live_played', 'live_route', 'tas_verified', 'shared_save'];

/* how the records write where a build runs: "(Linux x64)", or ", Windows (not run)" */
const IN_EMULATOR = /(?: in emulator|, in RetroArch's \w+ core(?: \([^)]*\))?)$/;
const ON = ON_LABEL;
/* the app opens a program on Windows only when it was run and checked there, and is on its own list: a
 * plugin's release can't add to that */
const runsOnWindows = (build, listed) =>
    systemOf(build) === 'Windows' &&
    CHECKED_ON_SCREEN.includes(build.verification) &&
    listed.has(build.id);

/* the core's list of Windows programs: the release's own where the support data carries it (SITE-61), else the
 * checkout's (a pull request's or a local build) */
const windowsListOf = support =>
    support.windowsBuilds ? new Set(support.windowsBuilds) : WINDOWS_BUILDS;

/* a build as the table shows it: its version without the system in brackets, or a checksum */
const buildRow = (build, runsIn) => {
    const demo = /WebAssembly/.test(build.label);
    const [level, tested] = TESTED[build.verification];
    return {
        version: build.label
            .replace(ON, '')
            .replace(IN_EMULATOR, '')
            .replace(/^GameCube, /, '')
            .replace(/ \((?:sha1|md5) [^)]*\)$/, ''),
        system: demo ? 'Any' : systemOf(build),
        runsIn: demo ? 'Website demo' : runsIn,
        level,
        tested,
    };
};

/* what the sdk's rules want of a game: an id the record says nothing of counts neither way */
const recordOf = game => {
    const { yes, partial, no } = game.features;
    const stateOf = id => {
        if (yes.includes(id)) return { state: 'yes' };
        if (id in partial) return { state: 'partial', note: partial[id] };
        return { state: no.includes(id) ? 'no' : 'na' };
    };
    return {
        features: Object.fromEntries(FEATURE_LIST.map(f => [f.id, stateOf(f.id)])),
        notInGameReasons: {},
        ...(game.playthrough ? { playthrough: game.playthrough } : {}),
    };
};

const slugOf = s =>
    s
        .normalize('NFD')
        .replace(/[\u0300-\u036f'’.]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

/** Whether Windows reads this entry: a build of it was seen there, or its system's reader runs there. */
const windowsRow = (entry, readsEmulators) => {
    if (entry.rows.some(r => r.system === 'Windows')) return null;
    const testing = entry.system === WINDOWS_CONSOLE && readsEmulators;
    return {
        version: 'Any',
        system: 'Windows',
        runsIn: entry.runsIn,
        level: 'off',
        tested: testing ? 'In testing' : 'Missing',
    };
};

/** Whether its one way onto Linux is a Windows program, which Proton runs (SITE-48), by the core's list `listed`
 * (SITE-61, 62); the programs a plugin's own release doesn't name come from the release's plugins' list (SITE-63). */
const throughProton = (builds, programs, listed, manifestBuilds) => {
    const known = manifestBuilds
        ? new Map(manifestBuilds.map(build => [build.id, build]))
        : MAIN_MANIFEST_BUILDS;
    const where = worksWhere(
        builds.flatMap(
            build => programs.find(program => program.id === build.id) ?? known.get(build.id) ?? [],
        ),
        id => listed.has(id),
    );
    return where !== undefined && where.includes('proton') && !where.includes('linux');
};

function entryOf(
    { support, plugin, game, readsEmulators },
    { system, runsIn, title, builds, links },
) {
    const record = recordOf(game);
    const slug = slugOf(title);
    if (!slug) throw new Error(`${game.gameId}: its name gives its page no address`);
    const named = linksOf(support, game);
    const entry = {
        slug,
        plugin: plugin.id,
        gameId: game.gameId,
        title,
        gameTitle: game.displayName ?? game.title,
        system,
        runsIn,
        emulator: runsIn in EMULATORS,
        links: named.length > 0 ? named : (links ?? EMULATORS[runsIn]?.links ?? PORTS[runsIn]),
        stars: supportStars(record).stars,
        groups: supportGroups(record),
        played: builds.some(b => b.verification === 'live_played'),
        rows: builds.map(b => buildRow(b, runsIn)),
    };
    const missing = windowsRow(entry, readsEmulators);
    if (missing) entry.rows.push(missing);
    const listed = windowsListOf(support);
    entry.windows =
        missing?.tested ?? (builds.some(b => runsOnWindows(b, listed)) ? 'In testing' : 'Missing');
    entry.proton = throughProton(builds, plugin.programs ?? [], listed, support.manifestBuilds);
    entry.needsNext = needsNext(support, { plugin, game, builds });
    return entry;
}

/* a plugin's game as the list has it: once, or, for a PC port that also reads the cartridge, once
 * for each system */
function entriesOf(of) {
    const { plugin, game } = of;
    const name = game.displayName ?? game.title;
    const pc = PC_GAME[game.gameId];
    if (!pc) {
        const where = PLUGIN_SYSTEM[plugin.id];
        if (!where)
            throw new Error(`${game.gameId}: tools/site/games.mjs does not say what it runs in`);
        const [system, runsIn] = where;
        return [entryOf(of, { system, runsIn, title: name, builds: game.builds })];
    }
    const port = game.builds.filter(b => !IN_EMULATOR.test(b.label));
    const cartridge = game.builds.filter(b => IN_EMULATOR.test(b.label));
    const entries = [
        entryOf(of, {
            system: 'PC',
            runsIn: pc.runsIn,
            title: pc.title ?? name,
            builds: port,
            links: pc.links,
        }),
    ];
    if (cartridge.length > 0) {
        if (!pc.console)
            throw new Error(`${game.gameId}: tools/site/games.mjs does not say its console`);
        const [system, runsIn] = pc.console;
        entries.push(entryOf(of, { system, runsIn, title: name, builds: cartridge }));
    }
    return entries;
}

/* Each page at an address of its own. An address the Mabel on offer brings is held by the game that has it there,
 * whatever another plugin's game is called since. Of two games of one name on two consoles, the later has its
 * console's name after it; `clash` is two that one console has, `holds` whether the first is the address's own */
function placed(entries, held) {
    const holds = e => {
        const own = held.get(e.slug);
        return own !== undefined && own.gameId === e.gameId && own.system === e.system;
    };
    const at = new Map();
    const takenBy = e => {
        const own = held.get(e.slug);
        return at.get(e.slug) ?? (own && own.plugin !== e.plugin ? own : undefined);
    };
    for (const entry of [...entries.filter(holds), ...entries.filter(e => !holds(e))]) {
        const other = takenBy(entry);
        if (other && other.system !== entry.system) entry.slug += `-${slugOf(entry.system)}`;
        const first = takenBy(entry);
        if (first) return { at, clash: { first, second: entry, holds: holds(first) } };
        at.set(entry.slug, entry);
    }
    return { at };
}

function addressed(support, { readsEmulators }) {
    /* a game of an older release's list may have no `features`: it brought none (SITE-60) */
    const entriesIn = plugins =>
        plugins.flatMap(p =>
            p.games.flatMap(g =>
                entriesOf({
                    support,
                    plugin: p,
                    game: { ...g, features: g.features ?? NO_FEATURES },
                    readsEmulators,
                }),
            ),
        );
    const held = placed(entriesIn(support.brings ?? []), new Map()).at;
    const entries = entriesIn(support.plugins);
    return { entries, clash: placed(entries, held).clash };
}

/** The first two games that can't both have a page, or undefined. */
export const clashIn = (support, app) => addressed(support, app).clash;

const gamesIn = entries => new Set(entries.map(e => e.gameId)).size;

/** Where Mabel reads this entry, in words: "Windows and Linux", "Linux, through Proton". */
export const readOn = ({ windows, proton }) =>
    `${windows === 'Missing' ? '' : 'Windows and '}Linux${proton ? ', through Proton' : ''}`;

/** The list: `systems` with their entries, most stars first, `count`, each game once, and `today`, those of
 * them that the Mabel on offer brings (SITE-53). */
export function siteGames(support, app) {
    const { entries, clash } = addressed(support, app);
    if (clash) throw new Error(`two games have the address games/${clash.second.slug}/`);
    const systems = SYSTEMS.map(system => ({
        system,
        entries: entries
            .filter(e => e.system === system)
            .sort((a, b) => b.stars - a.stars || a.title.localeCompare(b.title)),
    })).filter(s => s.entries.length > 0);
    const today = gamesIn(entries.filter(e => e.needsNext !== 'all'));
    return { systems, entries, count: gamesIn(entries), today };
}

/** The PC games Windows reads, each with its versions: the builds a record says ran there and were checked,
 * in the Mabel that is out. */
export function windowsPcGames(support) {
    const listed = windowsListOf(support);
    return support.plugins
        .flatMap(p => p.games.map(g => ({ p, g })))
        .map(({ p, g }) => ({
            name: PC_GAME[g.gameId]?.title ?? g.title,
            gameId: g.gameId,
            versions: g.builds
                .filter(
                    b =>
                        runsOnWindows(b, listed) &&
                        needsNext(support, { plugin: p, game: g, builds: [b] }) !== 'all',
                )
                .map(b => /(\d+(?:\.\d+)+)/.exec(b.label)?.[1])
                .filter(Boolean),
        }))
        .filter(g => g.versions.length > 0);
}

/** A plain list in words: "a", "a and b", "a, b and c". */
export const inWords = list =>
    list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;

/** What Windows reads, in words: the emulators' games only while the app does read them. */
export function windowsReads(support, { readsEmulators }) {
    const ports = windowsPcGames(support).map(g => g.name);
    return inWords([...(readsEmulators ? [`${WINDOWS_CONSOLE} games`] : []), ...ports]);
}
