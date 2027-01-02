/*
 * One comparison over every plugin's support records (docs/specs/game-support.md, SUPPORT-57, #1557).
 * Each record is checked alone, so two games that describe the same thing in the same words and
 * mark it differently pass. This lists each feature where the same note, or nearly the same, stands
 * beside different marks: the feature, the note, and the games under each mark.
 *
 *   node tools/support-compare.mjs [--dir <folder>]... [--offline]
 *
 * Reads, for each pinned plugin (`plugins.lock.json`), the `support.json` files of `dist/plugins/<id>`
 * when that holds any, else of its release through `gh` (not with `--offline`); and every `support.json`
 * under each `--dir` (a branch in progress). A game whose marks live in a README's table has no
 * notes to read: it is named as not read, never counted as agreeing.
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

/** A game from the text of its `support.json`: its notes by feature, with the mark each stands beside. */
export function readRecord(text, source) {
    const file = JSON.parse(text);
    const features = Object.entries(file.features ?? {}).map(([id, entry]) => ({
        id,
        state: entry.state,
        note: entry.note ?? '',
    }));
    return { source, gameId: file.gameId, title: file.title ?? file.gameId, features };
}

/** The clusters of notes that are one note, by feature: a note joins the first cluster it is
 * similar to. A note with no words is not compared. */
function clustersOf(entries) {
    const clusters = [];
    for (const entry of entries) {
        if (wordsOf(entry.note).size === 0) continue;
        const home = clusters.find(cluster => similarity(cluster.note, entry.note) >= SIMILAR_AT);
        if (home) home.entries.push(entry);
        else clusters.push({ note: entry.note, entries: [entry] });
    }
    return clusters;
}

/**
 * Every feature where a cluster of notes has more than one mark. `compared`: how many notes sat beside
 * another game's note of the same feature, so "nothing differs" can be told from "nothing to compare".
 */
export function compareRecords(games) {
    const byFeature = new Map();
    for (const game of games)
        for (const { id, state, note } of game.features)
            byFeature.set(id, [...(byFeature.get(id) ?? []), { game, state, note }]);
    const findings = [];
    let compared = 0;
    for (const [feature, entries] of byFeature) {
        for (const { note, entries: same } of clustersOf(entries)) {
            const titles = new Set(same.map(({ game }) => game.title));
            if (titles.size < 2) continue;
            compared += same.length;
            const marks = new Map();
            for (const { game, state } of same)
                marks.set(state, [...(marks.get(state) ?? []), game.title]);
            if (marks.size > 1) findings.push({ feature, note, marks: Object.fromEntries(marks) });
        }
    }
    return { findings, compared };
}

/** The lines a run prints: each finding, then what was read and what was not. */
export function reportLines({ findings, compared }, { games, unread }) {
    const lines = findings.flatMap(({ feature, note, marks }) => [
        `${feature}: "${note}"`,
        ...Object.entries(marks).map(([state, titles]) => `    ${state}: ${titles.join(', ')}`),
    ]);
    const read = `read ${games.length} games with ${compared} notes that stand beside another game's`;
    if (compared === 0) lines.push(`nothing to compare: ${read}`);
    else if (findings.length === 0) lines.push(`no note stands beside different marks: ${read}`);
    else lines.push(`${findings.length} notes stand beside different marks: ${read}`);
    for (const line of unread) lines.push(`not read: ${line}`);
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

/** What a folder on disk holds: the games read, and the READMEs that hold a table. */
export function readFolder(dir) {
    const { records, tables } = recordPaths(walk(dir).map(file => path.relative(dir, file)));
    return {
        games: records.map(file =>
            readRecord(fs.readFileSync(path.join(dir, file), 'utf8'), `${dir}: ${file}`),
        ),
        unread: tables.map(file => `${dir}: ${file} keeps its marks in a table`),
    };
}

/** What a pinned release holds, through `gh` (its arguments in, its output out). */
export function readRelease(pin, gh) {
    const ref = `v${pin.version}`;
    const tree = gh([
        'api',
        `repos/${pin.repo}/git/trees/${ref}?recursive=1`,
        '-q',
        '.tree[].path',
    ]);
    const { records, tables } = recordPaths(tree.split('\n').filter(Boolean));
    const fetch = file =>
        gh([
            'api',
            `repos/${pin.repo}/contents/${file.split('/').map(encodeURIComponent).join('/')}?ref=${ref}`,
            '-H',
            'Accept: application/vnd.github.raw',
        ]);
    return {
        games: records.map(file => readRecord(fetch(file), `${pin.id}@${ref}: ${file}`)),
        unread: tables.map(file => `${pin.id}@${ref}: ${file} keeps its marks in a table`),
    };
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
        const local = fs.existsSync(built) ? readFolder(built) : undefined;
        if (local && local.games.length > 0) take(local);
        else if (offline) unread.push(`${pin.id}: not built here, and --offline`);
        else take(readRelease(pin, gh));
    }
    for (const dir of dirs) take(readFolder(dir));
    return { games, unread };
}

function main() {
    const args = process.argv.slice(2);
    const dirs = args.flatMap((arg, at) => (args[at - 1] === '--dir' ? [path.resolve(arg)] : []));
    const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugins.lock.json'), 'utf8'));
    const read = gather({
        pins: lock.plugins,
        dirs,
        offline: args.includes('--offline'),
        distDir: path.join(ROOT, 'dist/plugins'),
        gh: ghArgs => execFileSync('gh', ghArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
    });
    const result = compareRecords(read.games);
    console.log(reportLines(result, read).join('\n'));
    process.exitCode = result.findings.length > 0 ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
