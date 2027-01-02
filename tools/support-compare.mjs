/*
 * One comparison over every plugin's support records (docs/specs/game-support.md, SUPPORT-63, #1557).
 * Each record is checked alone, so two games that describe the same thing in the same words and
 * mark it differently pass. This lists each feature where the same note, or nearly the same, stands
 * beside different marks: the feature, the note, and the games under each mark.
 *
 *   node tools/support-compare.mjs [--dir <folder>]... [--offline]
 *
 * Reads, for each pinned plugin (`plugins.lock.json`), the `support.json` files of `dist/plugins/<id>`
 * when that holds any, else of its release through `gh` (not with `--offline`); and every `support.json`
 * under each `--dir` (a branch in progress, of the plugin its folder or manifest names). A game is the
 * plugin's id and its game id; where a branch and a release both hold it, the branch's record is the
 * one read. A game whose marks live in a README's table has no notes to read: it is named as not
 * read, never counted as agreeing. Exit 0: something was compared, nothing differs; 1: a finding;
 * 2: nothing could be compared, or the run was wrong.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* two notes are "nearly the same" when this share of their words is common to both */
export const SIMILAR_AT = 0.6;
/* a word this short carries nothing ("a", "of"), and is dropped before notes are compared */
const WORD_MIN_CHARS = 3;
const SKIPPED = /(^|\/)(node_modules|\.git|\.claude|docs|verify)\//;

const wordsOf = text =>
    new Set(
        text
            .toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter(word => word.length >= WORD_MIN_CHARS),
    );

/** The share of words two notes have in common, of all the words in either. */
export function similarity(left, right) {
    const [one, two] = [wordsOf(left), wordsOf(right)];
    const common = [...one].filter(word => two.has(word)).length;
    const all = one.size + two.size - common;
    return all === 0 ? 0 : common / all;
}

/** A game from the text of its `support.json`: its notes by feature, with the mark each stands beside.
 * `plugin`: the id of the plugin it belongs to; `origin`: "branch" for a folder given, else "release". */
export function readRecord(text, source, plugin = '', origin = 'release') {
    const file = JSON.parse(text);
    const features = Object.entries(file.features ?? {}).map(([id, entry]) => ({
        id,
        state: entry.state,
        note: entry.note ?? '',
    }));
    const title = file.title ?? file.gameId;
    return { source, plugin, origin, gameId: file.gameId, title, features };
}

const keyOf = game => `${game.plugin}/${game.gameId}`;
function byText(one, two) {
    if (one === two) return 0;
    return one < two ? -1 : 1;
}

/**
 * One record for each game, by plugin and game id. A branch's record wins over a release's; of two
 * alike, the first given stays. Each one dropped is said in `notes`.
 */
export function settleGames(games) {
    const kept = new Map();
    const notes = [];
    for (const game of games) {
        const key = keyOf(game);
        const held = kept.get(key);
        if (held === undefined) {
            kept.set(key, game);
            continue;
        }
        const [win, lose] =
            game.origin === 'branch' && held.origin !== 'branch' ? [game, held] : [held, game];
        kept.set(key, win);
        const why = win.origin === lose.origin ? 'read twice' : 'the branch wins over the release';
        notes.push(`${key}: ${why}, ${lose.source} is dropped for ${win.source}`);
    }
    return { games: [...kept.values()], notes };
}

/** The groups of notes that are one note, by feature: notes joined by a chain of pairs that are each
 * similar, so the read order changes nothing. A note with no words is not compared. */
function clustersOf(entries) {
    const noted = entries.filter(entry => wordsOf(entry.note).size > 0);
    const group = noted.map((_, at) => at);
    const rootOf = at => {
        if (group[at] !== at) group[at] = rootOf(group[at]);
        return group[at];
    };
    noted.forEach((one, left) => {
        noted.forEach((two, right) => {
            if (left < right && similarity(one.note, two.note) >= SIMILAR_AT)
                group[rootOf(right)] = rootOf(left);
        });
    });
    const clusters = new Map();
    noted.forEach((entry, at) => {
        const root = rootOf(at);
        clusters.set(root, [...(clusters.get(root) ?? []), entry]);
    });
    return [...clusters.values()].map(same => ({
        note: same.map(entry => entry.note).sort(byText)[0],
        entries: same,
    }));
}

/**
 * Every feature where a cluster of notes has more than one mark, in order of feature and note.
 * `compared`: how many notes sat beside another game's note of the same feature, so "nothing differs"
 * can be told from "nothing to compare". `games`: how many games there were once each counted once.
 */
export function compareRecords(read) {
    const { games, notes } = settleGames(read);
    const shared = title => games.filter(other => other.title === title).length > 1;
    const nameOf = game => (shared(game.title) ? `${game.title} (${game.plugin})` : game.title);
    const byFeature = new Map();
    for (const game of games)
        for (const { id, state, note } of game.features)
            byFeature.set(id, [...(byFeature.get(id) ?? []), { game, state, note }]);
    const findings = [];
    let compared = 0;
    for (const [feature, entries] of byFeature) {
        for (const { note, entries: same } of clustersOf(entries)) {
            if (new Set(same.map(({ game }) => keyOf(game))).size < 2) continue;
            compared += same.length;
            const marks = new Map();
            for (const { game, state } of same)
                marks.set(state, [...(marks.get(state) ?? []), nameOf(game)]);
            if (marks.size > 1) {
                const sorted = [...marks.keys()].sort(byText);
                const named = sorted.map(state => [state, marks.get(state).sort(byText)]);
                findings.push({ feature, note, marks: Object.fromEntries(named) });
            }
        }
    }
    findings.sort((one, two) => byText(one.feature, two.feature) || byText(one.note, two.note));
    return { findings, compared, games: games.length, notes };
}

/** The lines a run prints: each finding, then what was read and what was not. */
export function reportLines({ findings, compared, games, notes = [] }, { unread }) {
    const lines = findings.flatMap(({ feature, note, marks }) => [
        `${feature}: "${note}"`,
        ...Object.entries(marks).map(([state, titles]) => `    ${state}: ${titles.join(', ')}`),
    ]);
    const read = `read ${games} games with ${compared} notes that stand beside another game's`;
    if (compared === 0) lines.push(`nothing to compare: ${read}`);
    else if (findings.length === 0) lines.push(`no note stands beside different marks: ${read}`);
    else lines.push(`${findings.length} notes stand beside different marks: ${read}`);
    for (const line of notes) lines.push(`read once: ${line}`);
    for (const line of unread) lines.push(`not read: ${line}`);
    if (unread.length > 0) lines.push(`incomplete: ${unread.length} sources were not read`);
    return lines;
}

/** The `support.json` files among a repository's paths, and the folders whose marks stand in a README. */
export function recordPaths(paths) {
    const kept = paths.filter(file => !SKIPPED.test(file) && file !== 'README.md');
    const records = kept.filter(file => file.endsWith('support.json'));
    const moved = new Set(records.map(file => file.replace(/support\.json$/, 'README.md')));
    const tables = kept.filter(file => /(^|\/)README\.md$/.test(file) && !moved.has(file));
    return { records, tables };
}

function walk(dir, found = []) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, item.name);
        if (item.isDirectory() && !SKIPPED.test(`${item.name}/`)) walk(full, found);
        else if (item.isFile()) found.push(full);
    }
    return found;
}

/* a README's folder names its game */
const tableLine = (source, file) =>
    `${source}: the game "${path.basename(path.dirname(file))}" (${file}) keeps its marks in a table`;

/** What a folder on disk holds: the games read, and the READMEs that hold a table. `plugin`: whose it is. */
export function readFolder(dir, plugin, origin = 'release') {
    const { records, tables } = recordPaths(walk(dir).map(file => path.relative(dir, file)));
    return {
        games: records.map(file =>
            readRecord(
                fs.readFileSync(path.join(dir, file), 'utf8'),
                `${dir}: ${file}`,
                plugin,
                origin,
            ),
        ),
        unread: tables.map(file => tableLine(dir, file)),
    };
}

/** What a pinned release holds, through `gh` (its arguments in, its output out). A file list GitHub
 * cut short is an error: the games missing from it would pass as never there. */
export function readRelease(pin, gh) {
    const ref = `v${pin.version}`;
    const tree = JSON.parse(gh(['api', `repos/${pin.repo}/git/trees/${ref}?recursive=1`]));
    if (tree.truncated)
        throw new Error(
            `${pin.id}@${ref}: GitHub cut its file list short, so its games can't all be read`,
        );
    const { records, tables } = recordPaths((tree.tree ?? []).map(item => item.path));
    const fetch = file =>
        gh([
            'api',
            `repos/${pin.repo}/contents/${file.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`,
            '-H',
            'Accept: application/vnd.github.raw',
        ]);
    return {
        games: records.map(file =>
            readRecord(fetch(file), `${pin.id}@${ref}: ${file}`, pin.id, 'release'),
        ),
        unread: tables.map(file => tableLine(`${pin.id}@${ref}`, file)),
    };
}

/** The plugin a folder given holds the branch of: the pin whose id or repository it is named for,
 * else the folder's own name. */
export function pluginOfDir(dir, pins) {
    const name = path.basename(path.resolve(dir));
    const pin = pins.find(
        ({ id, repo }) => id === name || repo.split('/').pop() === name || name.endsWith(`-${id}`),
    );
    return pin ? pin.id : name;
}

/** Every source the run was given, read; one that can't be read is named, never skipped. */
export function gather({ pins, dirs, offline, distDir, gh }) {
    const games = [];
    const unread = [];
    const take = part => {
        games.push(...part.games);
        unread.push(...part.unread);
    };
    for (const pin of pins) {
        const built = path.join(distDir, pin.id);
        const local = fs.existsSync(built) ? readFolder(built, pin.id) : undefined;
        if (local && local.games.length > 0) take(local);
        else if (offline) unread.push(`${pin.id}: not built here, and --offline`);
        else take(readRelease(pin, gh));
    }
    for (const dir of dirs) take(readFolder(dir, pluginOfDir(dir, pins), 'branch'));
    return { games, unread };
}

export const USAGE = 'usage: node tools/support-compare.mjs [--dir <folder>]... [--offline]';

/** The flags of a run, or what is wrong with them. */
export function parseArgs(args) {
    const dirs = [];
    let offline = false;
    for (let at = 0; at < args.length; at += 1) {
        const arg = args[at];
        if (arg === '--offline') offline = true;
        else if (arg === '--dir') {
            const folder = args[at + 1];
            if (folder === undefined || folder.startsWith('--'))
                return { error: '--dir needs a folder' };
            dirs.push(path.resolve(folder));
            at += 1;
        } else return { error: `unknown argument: ${arg}` };
    }
    return { dirs, offline };
}

/** What one run does: `log` gets each line; the exit code comes back (0 compared and none differ,
 * 1 a finding, 2 nothing compared or a wrong run). `deps`: the pins, where the built plugins are, and gh. */
export function run(args, { pins, distDir, gh, log }) {
    const parsed = parseArgs(args);
    if ('error' in parsed) {
        log(parsed.error);
        log(USAGE);
        return 2;
    }
    try {
        const read = gather({ pins, dirs: parsed.dirs, offline: parsed.offline, distDir, gh });
        const result = compareRecords(read.games);
        for (const line of reportLines(result, read)) log(line);
        if (result.findings.length > 0) return 1;
        return result.compared === 0 ? 2 : 0;
    } catch (error) {
        log(`could not compare: ${error instanceof Error ? error.message : String(error)}`);
        return 2;
    }
}

function main() {
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8'));
    process.exitCode = run(process.argv.slice(2), {
        pins: lock.plugins,
        distDir: path.join(ROOT, 'dist/plugins'),
        gh: ghArgs => execFileSync('gh', ghArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
        log: line => console.log(line),
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
