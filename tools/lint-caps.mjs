#!/usr/bin/env node
/**
 * ESLint warning/error caps (the Workspace3 ratchet).
 *
 *   yarn lint:caps            fail if any area's count is ABOVE its cap, naming what is new
 *   yarn lint:caps --update   lower caps to the current counts (never raises them); a rule or an
 *                             area with no cap yet gets its count
 *   yarn lint:caps --jobs 4   lint that many areas at once (CI; one at a time by default: each
 *                             takes a core and a gigabyte or so, too much for a shared laptop)
 *
 * Caps live in lint-caps.json, one entry per area; an area with none fails. A cap may only go down: raising one
 * needs a hand edit with a reason in the commit message.
 */
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAPS_FILE = path.join(ROOT, 'lint-caps.json');
const AREAS = [
    'packages/sdk',
    'packages/sources',
    'packages/drive',
    'packages/daemon',
    'packages/web',
    'tools',
    'scripts',
    'deploy',
    'tests',
];
/* Rules with thousands of warnings (#1440): counted apart, or one fixed name would make room for a
 * new warning of any other kind. */
const COUNTED_APART = ['no-nested-ternary', 'id-length', 'mabel/short-name'];
const WARNING = 1;
const ERROR = 2;
const MOST_LISTED = 20;

const run = promisify(execFile);

/** What ESLint says of an area: `{ file, line, endLine, rule, severity, text }` each. */
async function lintArea(area) {
    if (!fs.existsSync(path.join(ROOT, area))) return [];
    let out;
    try {
        const linted = await run(
            path.join(ROOT, 'node_modules/.bin/eslint'),
            ['--format', 'json', '--no-warn-ignored', area],
            { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
        );
        process.stderr.write(linted.stderr);
        out = linted.stdout;
    } catch (err) {
        /* ESLint exits 1 when there are errors; the JSON is still on stdout. (A comment starting
         * with the lowercase tool name is read as an ESLint directive.) */
        process.stderr.write(err.stderr ?? '');
        out = err.stdout;
        if (err.code !== 1 || !out) throw err;
    }
    return JSON.parse(out).flatMap(({ filePath, messages }) =>
        messages.map(({ line = 1, endLine = line, ruleId, severity, message }) => ({
            file: path.relative(ROOT, filePath),
            line,
            endLine,
            rule: ruleId ?? 'syntax',
            severity,
            text: message,
        })),
    );
}

/** Each area's problems, at most `jobs` areas linted at a time. */
async function lintAreas(jobs) {
    const problems = {};
    const waiting = [...AREAS];
    const worker = async () => {
        for (let area = waiting.shift(); area !== undefined; area = waiting.shift())
            problems[area] = await lintArea(area);
    };
    await Promise.all(Array.from({ length: jobs }, worker));
    return problems;
}

/** An area's problems under the name each is capped by: errors, warnings, and each rule counted apart. */
function byCap(problems) {
    const warnings = problems.filter(problem => problem.severity === WARNING);
    return {
        errors: problems.filter(problem => problem.severity === ERROR),
        warnings: warnings.filter(problem => !COUNTED_APART.includes(problem.rule)),
        ...Object.fromEntries(
            COUNTED_APART.map(rule => [rule, warnings.filter(problem => problem.rule === rule)]),
        ),
    };
}

/* lint-caps.json keeps the rules counted apart under `rules`; here every cap is read by its name */
const capsByName = ({ errors, warnings, rules = {} }) => ({ errors, warnings, ...rules });
const asEntry = ({ errors, warnings, ...rules }) => ({ errors, warnings, rules });

function git(...args) {
    return execFileSync('git', args, {
        cwd: ROOT,
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
    });
}

/** The lines added or changed since `commit`, by file: [first, last] each. A new file is all new. */
function changedSince(commit) {
    const changed = new Map();
    for (const file of git('ls-files', '-z', '--others', '--exclude-standard').split('\0'))
        changed.set(file, [[1, Infinity]]);
    let ranges = [];
    const diff = git('diff', '-U0', '--no-color', '--no-ext-diff', '--dst-prefix=b/', commit);
    for (const line of diff.split('\n')) {
        if (line.startsWith('+++ b/')) {
            ranges = [];
            changed.set(line.slice('+++ b/'.length), ranges);
        }
        const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (!hunk) continue;
        const first = Number(hunk[1]);
        const count = Number(hunk[2] ?? 1);
        if (count > 0) ranges.push([first, first + count - 1]);
    }
    return changed;
}

const LEFT_MAIN = 'since this branch left origin/main';
/** What to compare with, nearest first: the last commit, where the branch left main, and, on main
 * itself, the commit before. */
const COMPARED_WITH = [
    { words: 'since the last commit', commit: () => 'HEAD' },
    {
        words: LEFT_MAIN,
        commit: () => git('merge-base', 'HEAD', 'origin/main').trim(),
    },
    { words: 'since the commit before the last', commit: () => 'HEAD~1' },
];

/** The problems on changed lines, from the nearest comparison that accounts for all `excess`, and
 * whether the one with origin/main was needed and couldn't be made. */
function newProblems(problems, excess) {
    let found = { words: COMPARED_WITH[0].words, problems: [] };
    let mainMissing = false;
    for (const { words, commit } of COMPARED_WITH) {
        let changed;
        try {
            changed = changedSince(commit());
        } catch {
            /* no such commit here (no origin/main on the check runner, a first commit, no git at
             * all): the other comparisons still say what they can, and describeOver says which
             * was missing */
            if (words === LEFT_MAIN) mainMissing = true;
            continue;
        }
        const onChangedLines = problems.filter(({ file, line, endLine }) =>
            (changed.get(file) ?? []).some(([first, last]) => line <= last && endLine >= first),
        );
        if (onChangedLines.length > found.problems.length)
            found = { words, problems: onChangedLines };
        if (found.problems.length >= excess) break;
    }
    return { ...found, mainMissing };
}

/** What is over one cap, as the lines to print. */
function describeOver({ area, name, problems, cap }) {
    const over = `${area}: ${name} ${problems.length} > cap ${cap}`;
    const excess = problems.length - cap;
    const { words, problems: found, mainMissing } = newProblems(problems, excess);
    const seeAll = `see them all with: yarn eslint ${area}`;
    const noMain = `this checkout has no origin/main to compare with, so what the branch added can't be told; ${seeAll}`;
    if (found.length === 0)
        return [`${over} (${mainMissing ? noMain : `none is on a changed line; ${seeAll}`})`];
    const listed = found
        .slice(0, MOST_LISTED)
        .map(({ file, line, rule, text }) => `    ${file}:${line}  ${rule}  ${text}`);
    const left = found.length - listed.length;
    return [
        `${over}; on lines changed ${words}:`,
        ...listed,
        ...(left ? [`    and ${left} more`] : []),
        ...(mainMissing && found.length < excess ? [`    (${noMain})`] : []),
    ];
}

const jobsAt = process.argv.indexOf('--jobs');
const jobs = jobsAt === -1 ? 1 : Number(process.argv[jobsAt + 1]);
if (!Number.isInteger(jobs) || jobs < 1) throw new Error('--jobs takes a whole number from 1 up');

const update = process.argv.includes('--update');
const caps = fs.existsSync(CAPS_FILE) ? JSON.parse(fs.readFileSync(CAPS_FILE, 'utf8')) : {};
const next = { ...caps };
/* nothing is capped yet: this run writes the file */
const firstCaps = Object.keys(caps).length === 0;
const failures = [];

const problemsOf = await lintAreas(jobs);
for (const area of AREAS) {
    const problems = byCap(problemsOf[area]);
    const areaCaps = caps[area] ? capsByName(caps[area]) : {};
    const lowered = {};
    const columns = [];
    let isOver = false;
    if (!caps[area] && !firstCaps && !update)
        failures.push(`${area} has no caps; yarn lint:caps --update gives it its counts`);
    for (const [name, found] of Object.entries(problems)) {
        const cap = areaCaps[name];
        lowered[name] = Math.min(cap ?? found.length, found.length);
        columns.push(`${name} ${String(found.length).padStart(4)}/${cap ?? 'no cap'}`);
        if (cap === undefined && caps[area] && !update)
            failures.push(`${area}: ${name} has no cap; yarn lint:caps --update gives it one`);
        if (cap === undefined || found.length <= cap) continue;
        isOver = true;
        failures.push(...describeOver({ area, name, problems: found, cap }));
    }
    console.log(`${area.padEnd(18)} ${columns.join('  ')}${isOver ? '   OVER' : ''}`);
    next[area] = asEntry(lowered);
}

if (update || firstCaps) {
    fs.writeFileSync(CAPS_FILE, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`Caps written to ${path.relative(ROOT, CAPS_FILE)} (lowered only).`);
}
if (failures.length) {
    console.error(
        `\nLint caps exceeded — fix the new problems (caps only go down):\n  ${failures.join('\n  ')}`,
    );
    process.exit(1);
}
