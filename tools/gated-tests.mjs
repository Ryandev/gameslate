/*
 * The tests that need the player's own disc or cartridge skip when their variable isn't set, and the
 * run still exits 0. A gated file is told by what it does (`skipIf`, `runIf`, a `? describe :`), not
 * by its name: most disc tests don't end in `.disc.test.ts` (#1390 round 2). This tool makes that visible, and
 * leaves a record a release can ask for (RELPAGE-17, RELPAGE-18; `docs/specs/release-page.md` (in the core repo)).
 *
 *   node tools/gated-tests.mjs run      yarn test, keeping what ran: the record and the report
 *   node tools/gated-tests.mjs run --only-gated
 *                                       the gated files alone, on the machine that has the discs
 *   node tools/gated-tests.mjs run --only-gated --games <id>,<id>
 *                                       those of these games alone, added to the same tree's record
 *   node tools/gated-tests.mjs report   names each gated file with a skipped test, and the
 *                                       variable names it wanted (never a value), then each game's result;
 *                                       says so when no run has vouched for the files as they are now
 *
 * The record (`.gated-tests.json`, git-ignored) holds, per game, how many gated tests passed,
 * skipped and failed, and the tree they ran on: no path, no file name, no machine's name. The report
 * file (`.gated-tests.report.json`) holds paths and stays on this machine.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RECORD_FILE = '.gated-tests.json';
export const REPORT_FILE = '.gated-tests.report.json';
/* left out of the tree a record is of: a "Not run" line is written after the run (RELPAGE-25) */
const NOTES_DIR = 'release-notes';

/* a test that gates itself on something: `it.skipIf(x)`, `describe.runIf(x)`, `x ? describe : describe.skip` */
const GATES = /\.(?:skipIf|runIf)\s*\(|\?\s*(?:describe|it|test)(?:\.\w+)*\s*:/;
/* these gate on something that isn't a disc or a cartridge; outside a game's folder they belong to no game anyway */
const NOT_DISC = /(?:^|\/)(?:machine-paths|env-example|assets\.sandbox)\.test\.ts$/;

/** Whether a test file, by its path and source, holds tests that skip on something the machine may lack. */
export const isGated = (file, source) =>
    /\.test\.ts$/.test(file) && !NOT_DISC.test(file) && GATES.test(source);

/** The game a gated test file belongs to: `plugin/<id>/x.disc.test.ts` is `<id>`. */
export const gameOfTest = file => /^plugin\/([^/]+)\//.exec(file)?.[1];

/** The variable names a test file's source reads: a property of the environment, an index into it, or `requireLocalEnv` or `findLocalEnv` of a name. */
export function wantedVariables(source) {
    const names = new Set();
    const shapes = [
        /\benv\.([A-Z][A-Z0-9_]+)\b/g,
        /\b(?:env\[|(?:require|find)LocalEnv\()\s*['"]([A-Z][A-Z0-9_]+)['"]/g,
    ];
    for (const shape of shapes) for (const m of source.matchAll(shape)) names.add(m[1]);
    return [...names].sort();
}

/** The gated files of a vitest JSON report: `{ file, game, passed, skipped, failed }`, file from `root`. */
export function gatedFiles(report, root, readSource) {
    const files = [];
    for (const { name, status, assertionResults } of report.testResults) {
        const file = path.relative(root, name).split(path.sep).join('/');
        if (gameOfTest(file) === undefined || !isGated(file, readSource(file))) continue;
        const count = result => assertionResults.filter(a => a.status === result).length;
        files.push({
            file,
            game: gameOfTest(file),
            passed: count('passed'),
            skipped: count('pending') + count('skipped') + count('todo'),
            /* a file that couldn't be loaded failed with no test to show for it */
            failed: count('failed') || (status === 'failed' ? 1 : 0),
        });
    }
    return files;
}

/** The lines the check ends with: each gated file with a skipped test, its counts, and what it wanted. */
export function skippedLines(files, readSource) {
    const lines = [];
    for (const f of files.filter(x => x.skipped > 0)) {
        const wanted = wantedVariables(readSource(f.file));
        const says = wanted.length ? `wanted ${wanted.join(', ')}` : 'names no variable it wanted';
        const counts =
            f.passed === 0
                ? `gated tests all skipped: ${f.file} (${f.skipped} skipped)`
                : `gated tests partly skipped: ${f.file} (${f.skipped} skipped, ${f.passed} passed)`;
        lines.push(`${counts}: ${says}`);
    }
    return lines;
}

/** Per game: how many gated tests passed, skipped and failed, on `tree`; a failed game has no pass. Holds no path. */
export function recordOf(files, tree) {
    const games = {};
    for (const f of files) {
        if (f.game === undefined) continue;
        const was = games[f.game] ?? { passed: 0, skipped: 0, failed: 0 };
        games[f.game] = {
            passed: was.passed + f.passed,
            skipped: was.skipped + f.skipped,
            failed: was.failed + f.failed,
        };
    }
    for (const game of Object.values(games)) if (game.failed > 0) game.passed = 0;
    return { tree, games };
}

/** The record with a run's games put in: what `was` says of the same tree stays, unless the run knows better (RELPAGE-22). */
export function mergeRecords(was, now) {
    if (was?.tree !== now.tree) return now;
    const games = { ...was.games };
    for (const [id, next] of Object.entries(now.games)) {
        const old = games[id];
        /* a run without the discs only skips, which says nothing of a pass; a failure takes a run of every test */
        const allowed = old?.failed ? 0 : old?.skipped;
        const knowsLess = old !== undefined && !next.failed && next.skipped > allowed;
        if (!knowsLess) games[id] = next;
    }
    return { tree: now.tree, games };
}

/* what a game's line adds when the run just done knew less than the record: whose counts they are, and a kept failure's way out */
function keptText(kept, now) {
    if (now === undefined || now === kept) return '';
    const whose = ` (from an earlier run on this tree: this one skipped ${now.skipped})`;
    return kept.failed
        ? `${whose}: the failure stays until none is skipped: supply the files they want, or delete ${RECORD_FILE} (every game's record) and run again`
        : whose;
}

/** One line for each game of a record: its counts, and whether the run just done, `now`, knew less than they say. */
export const gameLines = (record, now) =>
    Object.entries(record.games)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(
            ([id, g]) =>
                `gated tests of ${id}: ${g.passed} passed, ${g.skipped} skipped, ${g.failed ?? 0} failed` +
                keptText(g, now?.games[id]),
        );

/* in a commit hook git names the index and folder of the repo committed to, which needn't be `repo` */
const outsideGit = () =>
    Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));

const git = (repo, args, env = {}) =>
    execFileSync('git', ['-C', repo, ...args], {
        encoding: 'utf8',
        env: { ...outsideGit(), ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

/** The tree of what `fill` puts in an empty index, without the notes and this tool's own files. */
function treeWithoutNotes(repo, fill) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-gated-'));
    try {
        const env = { GIT_INDEX_FILE: path.join(dir, 'index') };
        git(repo, fill, env);
        const out = [NOTES_DIR, `${RECORD_FILE}*`];
        git(repo, ['rm', '-r', '-f', '-q', '--cached', '--ignore-unmatch', '--', ...out], env);
        return git(repo, ['write-tree'], env);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/**
 * The tree the working tree would commit, the notes left out: what is tracked or new and not ignored.
 * A record half written by a killed run has a name git doesn't ignore, so that is left out by name.
 */
export const workingTree = repo => treeWithoutNotes(repo, ['add', '-A']);

/** The record, or undefined when there is none; one that can't be read counts as none, and is named. */
function readRecord(repo) {
    const file = path.join(repo, RECORD_FILE);
    if (!fs.existsSync(file)) return undefined;
    try {
        const record = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (typeof record?.tree === 'string' && typeof record.games === 'object' && record.games)
            return record;
    } catch {
        /* half written: said below, and the next run writes it whole */
    }
    console.error(`${RECORD_FILE} can't be read, so it counts as no record`);
    return undefined;
}

/** Writes `value` whole or not at all: a run stopped midway leaves the old file. */
function writeWhole(repo, name, value) {
    /* beside the file, for a rename can't cross disks */
    const half = path.join(repo, `${RECORD_FILE}.half`);
    fs.writeFileSync(half, value);
    fs.renameSync(half, path.join(repo, name));
}

/** One game's reason its gated tests don't vouch for this tree, or undefined when they do. */
function reasonFor({ id, title, record, tree, excused }) {
    const runIt = `node tools/gated-tests.mjs run --only-gated --games ${id}`;
    const there = `run ${runIt} on this commit, where the discs are`;
    if (record === undefined)
        return `${title}: no record of its disc or cartridge tests running (${RECORD_FILE}): ${there}`;
    if (record.tree !== tree)
        return `${title}: its disc or cartridge tests last ran on another tree than this release's: ${there}`;
    const own = record.games[id];
    if (own === undefined)
        return `${title}: no record of its disc or cartridge tests running on this commit: ${there}`;
    if (own.failed)
        return `${title}: ${own.failed} of its disc or cartridge tests failed on this commit: fix them, then ${there}, with none skipped`;
    if (excused) return undefined;
    const fix = `set the variables the check names and run ${runIt}, or write "Not run: <game id>: <why>" in the notes`;
    if (own.passed === 0)
        return `${title}: its disc or cartridge tests all skipped on this commit (${own.skipped} skipped, 0 passed): ${fix}`;
    if (own.skipped > 0)
        return `${title}: ${own.skipped} of its disc or cartridge tests skipped on this commit (${own.passed} passed): ${fix}`;
    return undefined;
}

/** The gated test files tracked at `at`, or in the working tree when `at` is undefined. */
function gatedPaths(repo, at) {
    const names = at
        ? git(repo, ['ls-tree', '-r', '--name-only', at, '--', 'plugin/'])
        : git(repo, ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'plugin/']);
    const source = f =>
        at ? git(repo, ['show', `${at}:${f}`]) : fs.readFileSync(path.join(repo, f), 'utf8');
    const gated = [...new Set(names.split('\n'))]
        /* a file taken out and not committed yet is still listed */
        .filter(f => at || fs.existsSync(path.join(repo, f)))
        .filter(f => gameOfTest(f) !== undefined && f.endsWith('.test.ts'))
        .filter(f => isGated(f, source(f)));
    const readsNotes = gated.filter(f => source(f).includes(NOTES_DIR));
    if (readsNotes.length)
        throw new Error(
            `a disc or cartridge test may not read ${NOTES_DIR}/, which its record leaves out (RELPAGE-25): ${readsNotes.join(', ')}`,
        );
    return gated;
}

/** A game with gated tests at `at`, and no record of them passing on that tree, is named. */
export function gatedProblems({ repo, at, games, notRun = [] }) {
    const gated = new Set(gatedPaths(repo, at).map(gameOfTest));
    const wanted = games.filter(g => gated.has(g.id));
    if (!wanted.length) return [];
    const record = readRecord(repo);
    const tree = treeWithoutNotes(repo, ['read-tree', at]);
    return wanted
        .map(g =>
            reasonFor({
                id: g.id,
                title: g.title,
                record,
                tree,
                excused: notRun.includes(g.id),
            }),
        )
        .filter(reason => reason !== undefined);
}

/** `release-page.mjs check`: each game with a heading and gated tests has a record of them running (RELPAGE-18). */
export function requireGatedTests({ repo, at = 'HEAD', notes, release }) {
    if (release.noun !== 'game') return;
    const headed = release.games.filter(g => notes.sections.some(s => s.name === g.title));
    const notRun = notes.notRun.flatMap(n => n.names);
    const problems = gatedProblems({ repo, at, games: headed, notRun });
    if (problems.length)
        throw new Error(`disc or cartridge tests that didn't run:\n- ${problems.join('\n- ')}`);
}

/** The gated files to run: all of them, or those of `games`, each of which must have some. */
function filesOf(repo, games) {
    const all = gatedPaths(repo, undefined);
    if (!games) return all;
    const known = new Set(all.map(gameOfTest));
    const unknown = games.filter(g => !known.has(g));
    if (unknown.length)
        throw new Error(
            `no gated tests of ${unknown.join(', ')}; the games with some: ${[...known].sort().join(', ')}`,
        );
    return all.filter(f => games.includes(gameOfTest(f)));
}

/*
 * vitest's own report doesn't hold an error outside every test (one thrown after its test ended), and
 * the exit status can't tell it from a failed test, so a reporter of ours counts them.
 */
const ERRORS_REPORTER = `import fs from 'node:fs';
export default class {
    onTestRunEnd(_modules, errors) {
        fs.writeFileSync(new URL('errors.txt', import.meta.url), String(errors.length));
    }
}
`;

/** Why a run says nothing of any game, or undefined when its report can be used. */
function brokenRun({ dir, report, status }) {
    const errors = path.join(dir, 'errors.txt');
    if (!report || !fs.existsSync(errors)) return 'the run ended before its report was written';
    const count = Number(fs.readFileSync(errors, 'utf8'));
    if (count !== 0)
        return `an error outside every test, which could touch any game (${count} in all)`;
    if (status !== 0 && !report.testResults.some(f => f.status === 'failed'))
        return 'the run failed and no test file says why';
    return undefined;
}

/** What a run says of its gated files; one it was to run and didn't has failed. */
function resultsOf({ repo, report, wanted, readSource }) {
    const files = gatedFiles(report, repo, readSource);
    const told = new Set(files.map(f => f.file));
    const lost = wanted.filter(f => !told.has(f));
    for (const file of lost) console.error(`gated tests never ran: ${file}`);
    return [
        ...files,
        ...lost.map(file => ({ file, game: gameOfTest(file), passed: 0, skipped: 0, failed: 1 })),
    ];
}

/** Says why nothing is recorded, and gives the run's exit status. */
function nothingRecorded({ repo, broken, status, onlyGated }) {
    const why = broken ?? 'files changed while the tests ran, so they vouch for no tree';
    console.error(`gated tests: nothing recorded: ${why}`);
    /* an older run's would be read as this one's */
    fs.rmSync(path.join(repo, REPORT_FILE), { force: true });
    /* a plain check is there to test, and people work on other files meanwhile: its tests have their say */
    return broken === undefined && !onlyGated ? (status ?? 1) : status || 1;
}

/** Runs the tests (the gated files alone with `onlyGated`, of `games` alone when given), writes the report and the record; the exit status. */
export function run(repo, { onlyGated = false, games, spawn = spawnSync } = {}) {
    const wanted = filesOf(repo, games);
    /* vitest given no file runs them all */
    if (onlyGated && !wanted.length) {
        console.log('no gated tests in this repo');
        return 0;
    }
    /* read for its warning alone: a run can take half an hour, and a file that can't be read is said before it */
    readRecord(repo);
    const tree = workingTree(repo);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-gated-'));
    const out = path.join(dir, 'report.json');
    const reporter = path.join(dir, 'errors-reporter.mjs');
    try {
        fs.writeFileSync(reporter, ERRORS_REPORTER);
        const which = onlyGated ? ['vitest', 'run', ...wanted] : ['test'];
        const { status } = spawn(
            'yarn',
            [
                ...which,
                '--reporter=default',
                '--reporter=json',
                `--reporter=${reporter}`,
                `--outputFile.json=${out}`,
            ],
            { cwd: repo, stdio: ['ignore', 'inherit', 'inherit'] },
        );
        const report = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : undefined;
        const broken = brokenRun({ dir, report, status });
        if (broken !== undefined || workingTree(repo) !== tree)
            return nothingRecorded({ repo, broken, status, onlyGated });
        const readSource = f => fs.readFileSync(path.join(repo, f), 'utf8');
        const files = resultsOf({ repo, report, wanted, readSource });
        writeWhole(repo, REPORT_FILE, `${JSON.stringify({ tree, files })}\n`);
        const now = recordOf(files, tree);
        /* read again: another run may have recorded a failure while this one went */
        const record = mergeRecords(readRecord(repo), now);
        writeWhole(repo, RECORD_FILE, `${JSON.stringify(record, null, 2)}\n`);
        /* the whole check ends with `report`, which prints them */
        if (onlyGated) for (const line of gameLines(record, now)) console.log(line);
        return status || (files.some(f => f.failed > 0) ? 1 : 0);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/** The gated files of the last run, or undefined when it wasn't on `tree`, or left no report this tool reads. */
function reportOn(repo, tree) {
    const file = path.join(repo, REPORT_FILE);
    if (!fs.existsSync(file)) return undefined;
    try {
        const last = JSON.parse(fs.readFileSync(file, 'utf8'));
        /* the form before #1433 is a bare list, which names no tree */
        return last?.tree === tree && Array.isArray(last.files) ? last.files : undefined;
    } catch {
        /* half written: the caller says there is none, and the next run writes it whole */
        return undefined;
    }
}

function report(repo) {
    const tree = workingTree(repo);
    const files = reportOn(repo, tree);
    const record = readRecord(repo);
    const isOfTree = record?.tree === tree;
    if (files === undefined)
        console.log(
            `gated tests: no run vouches for the files as they are now (they changed during the tests or since), so which were skipped isn't known${isOfTree ? '; an earlier run on them says:' : ''}`,
        );
    else
        for (const line of skippedLines(files, f => fs.readFileSync(path.join(repo, f), 'utf8')))
            console.log(line);
    if (isOfTree) for (const line of gameLines(record)) console.log(line);
}

const USAGE = 'usage: gated-tests.mjs run [--only-gated [--games <id>,<id>]] | report';

/** The options of `run`, or undefined when they make no sense. */
export function runOptions(args) {
    if (!args.length) return {};
    const [only, flag, list, ...rest] = args;
    if (only !== '--only-gated' || rest.length) return undefined;
    if (flag === undefined) return { onlyGated: true };
    const games = list?.split(',').filter(Boolean);
    return flag === '--games' && games?.length ? { onlyGated: true, games } : undefined;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const [command, ...args] = process.argv.slice(2);
    const options = command === 'run' ? runOptions(args) : undefined;
    try {
        if (options) process.exitCode = run(repo, options);
        else if (command === 'report' && !args.length) report(repo);
        else throw new Error(USAGE);
    } catch (err) {
        /* said in one line: a wrong name or flag is the caller's to put right */
        console.error(err instanceof Error ? err.message : err);
        process.exitCode = 1;
    }
}
