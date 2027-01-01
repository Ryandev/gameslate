/*
 * The tests that need the player's own disc or cartridge (`*.disc.test.ts`, `*.cart.test.ts`) skip
 * when their variable isn't set, and the run still exits 0. This tool makes that visible, and
 * leaves a record a release can ask for (RELPAGE-17, RELPAGE-18; `docs/specs/release-page.md` (in the core repo)).
 *
 *   node tools/gated-tests.mjs run      yarn test, keeping what ran: the record and the report
 *   node tools/gated-tests.mjs report   names each gated file whose tests all skipped, and the
 *                                       variable names it wanted (never a value)
 *
 * The record (`.gated-tests.json`, git-ignored) holds, per game, how many gated tests passed and
 * skipped and the tree they ran on: no path, no file name, no machine's name. The report file
 * (`.gated-tests.report.json`) holds paths and stays on this machine.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RECORD_FILE = '.gated-tests.json';
export const REPORT_FILE = '.gated-tests.report.json';
export const GATED = /\.(?:disc|cart)\.test\.ts$/;

/** The game a gated test file belongs to: `plugin/<id>/x.disc.test.ts` is `<id>`. */
export const gameOfTest = file => /^plugin\/([^/]+)\//.exec(file)?.[1];

/** The variable names a test file's source reads: a property of the environment, an index into it, or `requireLocalEnv` of a name. */
export function wantedVariables(source) {
    const names = new Set();
    const shapes = [
        /\benv\.([A-Z][A-Z0-9_]+)\b/g,
        /\b(?:env\[|requireLocalEnv\()\s*['"]([A-Z][A-Z0-9_]+)['"]/g,
    ];
    for (const shape of shapes) for (const m of source.matchAll(shape)) names.add(m[1]);
    return [...names].sort();
}

/** The gated files of a vitest JSON report: `{ file, game, passed, skipped, failed }`, file from `root`. */
export function gatedFiles(report, root) {
    const files = [];
    for (const { name, assertionResults } of report.testResults) {
        const file = path.relative(root, name).split(path.sep).join('/');
        if (!GATED.test(file)) continue;
        const count = status => assertionResults.filter(a => a.status === status).length;
        files.push({
            file,
            game: gameOfTest(file),
            passed: count('passed'),
            skipped: count('pending') + count('skipped') + count('todo'),
            failed: count('failed'),
        });
    }
    return files;
}

/** The lines the check ends with: each gated file that ran nothing, and what it wanted. */
export function skippedLines(files, readSource) {
    const lines = [];
    for (const f of files.filter(x => x.passed === 0 && x.failed === 0)) {
        const wanted = wantedVariables(readSource(f.file));
        const says = wanted.length ? `wanted ${wanted.join(', ')}` : 'names no variable it wanted';
        lines.push(`gated tests all skipped: ${f.file} (${f.skipped} skipped): ${says}`);
    }
    return lines;
}

/** Per game: how many gated tests passed and skipped, on `tree`. Holds no path. */
export function recordOf(files, tree) {
    const games = {};
    for (const f of files) {
        if (f.game === undefined) continue;
        const was = games[f.game] ?? { passed: 0, skipped: 0 };
        games[f.game] = { passed: was.passed + f.passed, skipped: was.skipped + f.skipped };
    }
    return { tree, games };
}

const git = (repo, args, env = {}) =>
    execFileSync('git', ['-C', repo, ...args], {
        encoding: 'utf8',
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

/** The tree the working tree would commit: what is tracked or new and not ignored. */
export function workingTree(repo) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-gated-'));
    try {
        const env = { GIT_INDEX_FILE: path.join(dir, 'index') };
        git(repo, ['add', '-A'], env);
        return git(repo, ['write-tree'], env);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/** One game's reason its gated tests don't vouch for this tree, or undefined when they do. */
function reasonFor({ title, own, record, tree }) {
    if (record === undefined)
        return `${title}: no record of its disc or cartridge tests running (${RECORD_FILE}): run yarn run check on this commit`;
    if (record.tree !== tree)
        return `${title}: its disc or cartridge tests last ran on another tree than this release's: run yarn run check on this commit`;
    if (!own || own.passed === 0)
        return `${title}: its disc or cartridge tests all skipped on this commit (${own?.skipped ?? 0} skipped, 0 passed): set the variables the check names and run it again`;
    return undefined;
}

/** A game with gated tests at `at`, and no record of them passing on that tree, is named. */
export function gatedProblems({ repo, at, games }) {
    const tracked = git(repo, ['ls-tree', '-r', '--name-only', at, '--', 'plugin/']).split('\n');
    const gated = new Set(tracked.filter(f => GATED.test(f)).map(gameOfTest));
    const wanted = games.filter(g => gated.has(g.id));
    if (!wanted.length) return [];
    const file = path.join(repo, RECORD_FILE);
    const record = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : undefined;
    const tree = git(repo, ['rev-parse', `${at}^{tree}`]);
    return wanted
        .map(g => reasonFor({ title: g.title, own: record?.games?.[g.id], record, tree }))
        .filter(reason => reason !== undefined);
}

/** `release-page.mjs check`: each game with a heading and gated tests has a record of them running (RELPAGE-18). */
export function requireGatedTests({ repo, at = 'HEAD', notes, release }) {
    if (release.noun !== 'game') return;
    const headed = release.games.filter(g => notes.sections.some(s => s.name === g.title));
    const problems = gatedProblems({ repo, at, games: headed });
    if (problems.length)
        throw new Error(`disc or cartridge tests that didn't run:\n- ${problems.join('\n- ')}`);
}

function run(repo) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-gated-'));
    const out = path.join(dir, 'report.json');
    try {
        const { status } = spawnSync(
            'yarn',
            ['test', '--reporter=default', '--reporter=json', `--outputFile.json=${out}`],
            { cwd: repo, stdio: ['ignore', 'inherit', 'inherit'] },
        );
        if (status !== 0) return status ?? 1;
        const files = gatedFiles(JSON.parse(fs.readFileSync(out, 'utf8')), repo);
        fs.writeFileSync(path.join(repo, REPORT_FILE), `${JSON.stringify(files)}\n`);
        const record = recordOf(files, workingTree(repo));
        fs.writeFileSync(path.join(repo, RECORD_FILE), `${JSON.stringify(record, null, 2)}\n`);
        return 0;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

function report(repo) {
    const files = JSON.parse(fs.readFileSync(path.join(repo, REPORT_FILE), 'utf8'));
    for (const line of skippedLines(files, f => fs.readFileSync(path.join(repo, f), 'utf8')))
        console.log(line);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const [command] = process.argv.slice(2);
    if (command === 'run') process.exit(run(repo));
    else if (command === 'report') report(repo);
    else {
        console.error('usage: gated-tests.mjs run | report');
        process.exit(1);
    }
}
