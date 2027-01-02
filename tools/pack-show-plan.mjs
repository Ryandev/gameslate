import path from 'node:path';
import { assetCodeHash } from './demo-build-record.mjs';

/*
 * The parts of `tools/pack-show.mjs` that can be wrong without a browser (docs/specs/pack-show.md):
 * the arguments, the states file, the refusal of the player's folders, and the sheets' layout and words.
 * Nothing here reads a file or starts a process, so each is tested as it is (tests/pack-show-plan.test.ts).
 */

/* The app's three spoiler levels. A tool run by Node can't import the sdk (its index names `./x.js`
 * files), so the list is copied, and a test fails when the sdk's differs. */
export const SHOW_LEVELS = ['found', 'left', 'all'];
export const SHOW_TABS = ['map', 'inventory', 'missions', 'reference'];
export const SCREENS = {
    phone: { width: 390, height: 844 },
    ipad: { width: 820, height: 1180 },
};

export const SHOW_ENGINES = ['webkit', 'chromium'];
const FLAGS = ['plugin', 'states', 'maps', 'tabs', 'spoilers', 'out', 'data', 'engine'];
const OPTIONAL_FLAGS = ['data', 'engine'];
const LIST_OF_TABS = SHOW_TABS.join(', ');
const CHAT_REFUSED = "chat isn't offered: no AI is set up in a daemon of its own";

/* the geometry of a sheet, in px */
const MAX_PICTURE_WIDTH = 480;
const MARGIN = 16;
const GAP = 16;
const TITLE_HEIGHT = 40;
const LABEL_HEIGHT = 32;
const TAB_HEIGHT = 28;

/* the wrapper's frame of a state, as `tools/demo-open-daemon.mjs`'s `newGameState` has it */
const CAPABILITIES = ['location', 'map_2d', 'objectives', 'inventory', 'stats', 'chat_chips'];

/** The flags' values by name; a flag with no value, or whose value is the next flag, is a problem. */
function flagValues(argv, problems) {
    const given = new Map();
    for (let at = 0; at < argv.length; at++) {
        const word = argv[at];
        if (!word.startsWith('--')) {
            problems.push(`"${word}" is not a flag`);
            continue;
        }
        const name = word.slice(2);
        const next = argv[at + 1];
        const hasValue = next !== undefined && !next.startsWith('--');
        if (hasValue) at++;
        if (!FLAGS.includes(name)) problems.push(`${word} is not a flag`);
        else if (given.has(name)) problems.push(`${word} is given twice`);
        else if (hasValue) given.set(name, next);
        else {
            given.set(name, undefined);
            problems.push(`${word} has no value`);
        }
    }
    return given;
}

/** The tabs in `text`, in order; what is wrong with them goes to `problems`. */
function tabsOf(text, problems) {
    const tabs = [];
    for (const word of text.split(',')) {
        const tab = word.toLowerCase();
        if (tab === 'chat') problems.push(CHAT_REFUSED);
        else if (!SHOW_TABS.includes(tab))
            problems.push(`"${word}" is not a tab (${LIST_OF_TABS})`);
        else if (tabs.includes(tab)) problems.push(`${tab} is given twice in --tabs`);
        else tabs.push(tab);
    }
    return tabs;
}

/**
 * The command line as options, or every problem with it at once (PACKSHOW-01 to 03, 08):
 * `{ kind: 'ok', options }` or `{ kind: 'bad', problems }`.
 */
export function parseArgs(argv) {
    const problems = [];
    const given = flagValues(argv, problems);
    for (const name of FLAGS)
        if (!given.has(name) && !OPTIONAL_FLAGS.includes(name))
            problems.push(`--${name} is missing`);
    const tabsText = given.get('tabs');
    const tabs = tabsText === undefined ? [] : tabsOf(tabsText, problems);
    const level = given.get('spoilers');
    if (level !== undefined && !SHOW_LEVELS.includes(level))
        problems.push(`"${level}" is not a spoiler level (${SHOW_LEVELS.join(', ')})`);
    const engine = given.get('engine') ?? SHOW_ENGINES[0];
    if (!SHOW_ENGINES.includes(engine))
        problems.push(`"${engine}" is not an engine (${SHOW_ENGINES.join(', ')})`);
    if (problems.length > 0) return { kind: 'bad', problems };
    return {
        kind: 'ok',
        options: {
            engine,
            plugin: given.get('plugin'),
            states: given.get('states'),
            maps: given.get('maps'),
            tabs,
            level,
            out: given.get('out'),
            data: given.get('data'),
        },
    };
}

/** A label as a file name: lower case, letters and digits joined by single dashes; '' when it has none. */
export const slugOf = label =>
    label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

/* a game id names a folder and a file: no separator, no `..`, no leading dot */
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);

/** What is wrong with state `at`, by place; it is the state the game's wrapper would stream (PACKSHOW-05). */
function stateProblems(entry, at) {
    const problems = [];
    const place = `states[${at}]`;
    if (!isObject(entry)) return [`${place} is not an object with a label and a state`];
    if (typeof entry.label !== 'string' || entry.label.trim() === '')
        problems.push(`${place}.label is missing or empty`);
    if (!isObject(entry.state)) problems.push(`${place}.state is not an object`);
    else
        for (const part of ['phase', 'provenance'])
            if (entry.state[part] === undefined) problems.push(`${place}.state.${part} is missing`);
    return problems;
}

/**
 * The states file's text as `{ kind: 'ok', gameId, states: [{ label, slug, frame }] }`, or every fault
 * by place (PACKSHOW-04 to 06). A frame is what the wrapper streams for the state, and the state in it is
 * the file's, with nothing added.
 */
export function parseStatesFile(text) {
    let file;
    try {
        file = JSON.parse(text);
    } catch {
        /* Reported: the command prints it and ends with exit code 1. */
        return { kind: 'bad', problems: ['the states file is not JSON'] };
    }
    if (!isObject(file))
        return {
            kind: 'bad',
            problems: ['the states file is not an object with gameId and states'],
        };
    const problems = [];
    if (typeof file.gameId !== 'string' || file.gameId === '')
        problems.push('gameId is missing or not text');
    else if (!PLAIN_NAME.test(file.gameId))
        problems.push(`gameId "${file.gameId}" is not a plain name`);
    if (!Array.isArray(file.states)) problems.push('states is not a list');
    else if (file.states.length === 0) problems.push('states has none');
    const entries = Array.isArray(file.states) ? file.states : [];
    const states = [];
    const named = new Map();
    for (const [at, entry] of entries.entries()) {
        const found = stateProblems(entry, at);
        problems.push(...found);
        if (found.length > 0 || typeof entry.label !== 'string') continue;
        const slug = slugOf(entry.label);
        const first = named.get(slug);
        if (slug === '')
            problems.push(`states[${at}].label "${entry.label}" has no letters or digits`);
        else if (first !== undefined)
            problems.push(
                `states[${at}].label "${entry.label}" makes the name ${slug}, as "${first}" does`,
            );
        else named.set(slug, entry.label);
        states.push({
            label: entry.label,
            slug,
            frame: {
                type: 'bridge:state',
                gameId: file.gameId,
                stateSchemaVersion: 1,
                capabilities: CAPABILITIES,
                state: entry.state,
            },
        });
    }
    if (problems.length > 0) return { kind: 'bad', problems };
    return { kind: 'ok', gameId: file.gameId, states };
}

const pathFor = platform => (platform === 'win32' ? path.win32 : path.posix);
/* macOS and Windows keep the capitals of a name but don't tell two names apart by them */
const foldsCase = platform => platform === 'darwin' || platform === 'win32';
const MOVED_BY = [
    'MABEL_INSTALLED_DIR',
    'MABEL_LOCAL_ASSETS_DIR',
    'MABEL_PLUGINS_DIR',
    'MABEL_APP_DIR',
];

/** The player's own folders: data, config and cache under `home` (the same layout on Linux and Windows,
 * `packages/sources/src/os/home-dirs.ts`), and where `env` moves them (PACKSHOW-07). */
export function playerFolders(home, env, platform = process.platform) {
    const api = pathFor(platform);
    const moved = MOVED_BY.map(name => env[name]).filter(
        value => value !== undefined && value !== '',
    );
    return [
        api.join(home, '.local', 'share', 'mabel'),
        api.join(home, '.config', 'mabel'),
        api.join(home, '.cache', 'mabel'),
        ...moved.map(folder => api.resolve(folder)),
    ];
}

/* `dir` with every link in it followed, as far as it exists: what is not made yet is kept as it was written */
function realPathOf(dir, realpath, api) {
    const rest = [];
    let at = dir;
    for (;;) {
        const real = realpath(at);
        if (real !== undefined) return api.join(real, ...rest);
        const parent = api.dirname(at);
        if (parent === at) return dir;
        rest.unshift(api.basename(at));
        at = parent;
    }
}

/**
 * Why `dir` can't be the daemon's data or out folder: it is, holds or lies inside one of the player's;
 * undefined when none (PACKSHOW-07). `realpath(place)` is the place with its links followed, or undefined
 * when there is no such place (`fs.realpathSync` in the command); `platform` says whether capitals count.
 */
export function dataFolderProblem(dir, folders, options = {}) {
    const { realpath = place => place, platform = process.platform } = options;
    const api = pathFor(platform);
    const key = place => (foldsCase(platform) ? place.toLowerCase() : place);
    const given = api.resolve(dir);
    const here = realPathOf(given, realpath, api);
    const ours = given === here ? given : `${given} (really ${here})`;
    for (const folder of folders) {
        const real = realPathOf(api.resolve(folder), realpath, api);
        const theirs = real === folder ? folder : `${folder} (really ${real})`;
        if (key(here) === key(real)) return `${ours} is the player’s own folder`;
        if (key(here).startsWith(key(real) + api.sep))
            return `${ours} is inside the player’s folder ${theirs}`;
        if (key(real).startsWith(key(here) + api.sep))
            return `${ours} holds the player’s folder ${theirs}`;
    }
    return undefined;
}

/** The options with every path made absolute from `cwd`: the data folder is a home and a socket's folder, so a
 * relative one would mean something else to the daemon (PACKSHOW-07). */
export function absoluteOptions(options, cwd) {
    const absolute = place => (place === undefined ? undefined : path.resolve(cwd, place));
    return {
        ...options,
        plugin: absolute(options.plugin),
        states: absolute(options.states),
        maps: absolute(options.maps),
        out: absolute(options.out),
        data: absolute(options.data),
    };
}

/** Everything wrong with where the command would write, by flag: `--data` and `--out` against the player's
 * folders, and `--data` against being empty (PACKSHOW-07, 08). `entriesOf(dir)` is what a folder holds, or undefined. */
export function folderProblems({ options, home, env, platform, realpath, entriesOf }) {
    const folders = playerFolders(home, env, platform);
    const problems = [];
    if (options.data !== undefined)
        problems.push(
            ...[
                dataFolderProblem(options.data, folders, { realpath, platform }),
                notEmptyProblem(options.data, entriesOf(options.data)),
            ]
                .filter(problem => problem !== undefined)
                .map(problem => `--data: ${problem}`),
        );
    const outProblem = dataFolderProblem(options.out, folders, { realpath, platform });
    if (outProblem !== undefined) problems.push(`--out: ${outProblem}`);
    return problems;
}

/** Why `dir` can't be written into: `entries` is what it holds, or undefined when there is no such folder (PACKSHOW-08). */
export function notEmptyProblem(dir, entries) {
    if (entries === undefined || entries.length === 0) return undefined;
    const things = entries.length === 1 ? '1 thing' : `${entries.length} things`;
    return `${dir} is not empty (${things} in it): the command writes only into a new or empty folder`;
}

/** The sheet of one screen size: where every row, tab name and picture goes (PACKSHOW-09, 10). */
function sheetOf({ gameId, level, tabs, labels }, [screen, size]) {
    const picWidth = Math.min(size.width, MAX_PICTURE_WIDTH);
    const picture = { width: picWidth, height: Math.round((size.height * picWidth) / size.width) };
    const rowHeight = LABEL_HEIGHT + TAB_HEIGHT + picture.height;
    const top = MARGIN + TITLE_HEIGHT;
    const columns = tabs.map((tab, at) => ({ tab, x: MARGIN + at * (picture.width + GAP) }));
    const rows = labels.map((label, at) => ({ label, y: top + at * (rowHeight + GAP) }));
    const cells = rows.flatMap((row, rowAt) =>
        columns.map((column, columnAt) => ({
            row: rowAt,
            column: columnAt,
            label: row.label,
            tab: column.tab,
            x: column.x,
            y: row.y + LABEL_HEIGHT + TAB_HEIGHT,
        })),
    );
    return {
        gameId,
        level,
        screen,
        screenSize: size,
        file: `${gameId}-${screen}-${level}.png`,
        picture,
        margin: MARGIN,
        gap: GAP,
        titleHeight: TITLE_HEIGHT,
        labelHeight: LABEL_HEIGHT,
        tabHeight: TAB_HEIGHT,
        width: MARGIN * 2 + tabs.length * picture.width + (tabs.length - 1) * GAP,
        height: top + labels.length * rowHeight + (labels.length - 1) * GAP + MARGIN,
        columns,
        rows,
        cells,
    };
}

/**
 * The build record the daemon keeps beside built maps, naming `manifest`'s plugin as the one that built
 * them, or `{ kind: 'none' }` for a plugin with no asset code, which builds no maps and so has nothing for the
 * app to compare (PACKSHOW-18). Without it the app says the maps are older than the plugin on every picture.
 */
export function buildRecordFor(manifest, builtAt) {
    if (manifest.assets === undefined) return { kind: 'none' };
    return {
        kind: 'record',
        record: {
            schemaVersion: 1,
            builtAt,
            builtWith: {
                pluginId: manifest.id,
                name: manifest.name,
                version: manifest.version,
                sha256: assetCodeHash(manifest),
            },
        },
    };
}

/** One sheet per screen size for these states' `labels` and `tabs`, in the order given. */
export function sheetPlan(input) {
    return Object.entries(SCREENS).map(screen => sheetOf(input, screen));
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escaped = text => String(text).replace(/[&<>"']/g, character => ESCAPES[character]);

/**
 * The page a sheet is drawn from: every word as text (PACKSHOW-11). `pictures` has one entry per cell of
 * the plan, in its order: `{ kind: 'picture', url }` or `{ kind: 'note', text }` for what can't be drawn.
 */
export function sheetHtml(sheet, pictures) {
    if (pictures.length !== sheet.cells.length)
        throw new Error(
            `the sheet has ${sheet.cells.length} cells and was given ${pictures.length} pictures`,
        );
    const box = ({ left, top, width, height }) =>
        `position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px`;
    const words = (text, place) =>
        `<div style="${box(place)};overflow:hidden;white-space:nowrap">${escaped(text)}</div>`;
    const { picture, margin } = sheet;
    const inside = sheet.width - 2 * margin;
    const parts = [
        words(`${sheet.gameId}, ${sheet.level}, ${sheet.screen}`, {
            left: margin,
            top: margin,
            width: inside,
            height: sheet.titleHeight - margin,
        }),
        ...sheet.rows.map(row =>
            words(row.label, {
                left: margin,
                top: row.y,
                width: inside,
                height: sheet.labelHeight,
            }),
        ),
        ...sheet.cells.map((cell, at) => {
            const shown = pictures[at];
            const name = words(cell.tab, {
                left: cell.x,
                top: cell.y - sheet.tabHeight,
                width: picture.width,
                height: sheet.tabHeight,
            });
            const place = box({ left: cell.x, top: cell.y, ...picture });
            if (shown.kind === 'picture')
                return `${name}<img src="${escaped(shown.url)}" style="${place}" alt="">`;
            return `${name}<div style="${place};border:1px dashed #888;box-sizing:border-box;padding:8px">${escaped(shown.text)}</div>`;
        }),
    ];
    return `<!doctype html><meta charset="utf-8"><body style="margin:0;position:relative;width:${sheet.width}px;height:${sheet.height}px;background:#fff;color:#111;font:16px sans-serif">${parts.join('')}</body>`;
}
