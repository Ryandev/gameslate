/*
 * What ESLint finds on the lines a commit changes: shared by `yarn lint:caps` (which names what is
 * new when a cap is passed) and `check-and-commit --remote` (which refuses a commit whose named
 * files bring a problem, before anything is sent to the gaming PC; REMOTE-48, REMOTE-49, #1615).
 *
 * The same file is the core's `tools/new-lint-problems.mjs` and the plugin template's; the template
 * test fails when they differ.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';

const LINTABLE = /\.(?:ts|tsx|mjs)$/;
const MOST_LISTED = 20;
const UNTYPED_CONFIG = 'tools/eslint-untyped.config.mjs';
const MAX_BUFFER_BYTES = 256 * 1024 * 1024;

/** The lines added or changed in a `git diff -U0` text, by file: [first, last] each. */
export function changedRanges(diff) {
    const changed = new Map();
    let ranges = [];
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

/** The files a `git diff -M` text says were renamed: new path to old path (a pure rename has no lines). */
export function renamedFiles(diff) {
    const renamed = new Map();
    let from;
    for (const line of diff.split('\n')) {
        if (line.startsWith('rename from ')) from = line.slice('rename from '.length);
        else if (line.startsWith('rename to ') && from !== undefined) {
            renamed.set(line.slice('rename to '.length), from);
            from = undefined;
        }
    }
    return renamed;
}

/** Whether a problem (`file`, `line`, `endLine`) touches a line `changed` (from `changedRanges`) lists. */
export function onChangedLine({ file, line, endLine }, changed) {
    return (changed.get(file) ?? []).some(([first, last]) => line <= last && endLine >= first);
}

/* Rules that measure a whole function or a whole file: any edit inside one touches its lines. */
const WHOLE_RULES = new Set(['max-lines', 'max-lines-per-function']);

/** A whole-rule problem's identity across versions: the rule and its message with the counts taken out. */
const wholeKey = ({ rule, text }) => `${rule}|${text.replace(/\d+/g, 'N')}`;

/**
 * The problems on changed lines that are new. Each whole-rule one counts only beyond what HEAD's copy
 * already had of the same kind: an edit inside an old too-long function is not a new problem.
 */
function newOnes(found, atHead) {
    const had = new Map();
    for (const problem of atHead.filter(({ rule }) => WHOLE_RULES.has(rule)))
        had.set(wholeKey(problem), (had.get(wholeKey(problem)) ?? 0) + 1);
    const seen = new Map();
    return found.filter(problem => {
        if (!WHOLE_RULES.has(problem.rule)) return true;
        const key = wholeKey(problem);
        seen.set(key, (seen.get(key) ?? 0) + 1);
        return seen.get(key) > (had.get(key) ?? 0);
    });
}

/**
 * The refusal for the named files, or undefined when none brings a problem. `lint(files)` answers
 * `{ kind: 'linted', problems }` or `{ kind: 'failed', reason }`; `lintHead(file, headPath)` the same for
 * HEAD's copy, which sits at `headPath` (the old name of a renamed file);
 * `readDiff(files)` is `{ kind: 'read', diff }` (`git diff -M -U0` against HEAD, so a rename is paired: it
 * names no path, for the old name of a renamed file must be in it too) or
 * `{ kind: 'failed', reason }`; `isNewFile(file)` says HEAD lacks it (all of it is new); `exists(file)`
 * says it is on the disk (a deleted or renamed-away file has nothing to lint).
 */
export function lintRefusal({ paths, lint, lintHead, readDiff, isNewFile, exists }) {
    const files = paths
        .map(file => path.posix.normalize(file))
        .filter(file => LINTABLE.test(file) && exists(file));
    if (files.length === 0) return undefined;
    const linted = lint(files);
    if (linted.kind === 'failed')
        return `lint: ESLint could not be run on the named files (${linted.reason}): nothing sent, nothing committed`;
    if (linted.problems.length === 0) return undefined;
    const diff = readDiff(files);
    if (diff.kind === 'failed')
        return `lint: git could not say what changed (${diff.reason}): nothing sent, nothing committed`;
    const changed = changedRanges(diff.diff);
    const renamed = renamedFiles(diff.diff);
    const isAllNew = file => isNewFile(file) && !renamed.has(file);
    for (const file of files) if (isAllNew(file)) changed.set(file, [[1, Infinity]]);
    const onChanged = linted.problems.filter(problem => onChangedLine(problem, changed));
    const found = [];
    for (const file of files) {
        const ofFile = onChanged.filter(problem => problem.file === file);
        if (isAllNew(file) || !ofFile.some(({ rule }) => WHOLE_RULES.has(rule))) {
            found.push(...ofFile);
            continue;
        }
        const head = lintHead(file, renamed.get(file) ?? file);
        if (head.kind === 'failed')
            return `lint: ESLint could not be run on HEAD's ${file} (${head.reason}): nothing sent, nothing committed`;
        found.push(...newOnes(ofFile, head.problems));
    }
    if (found.length === 0) return undefined;
    const listed = found
        .slice(0, MOST_LISTED)
        .map(({ file, line, rule, text }) => `    ${file}:${line}  ${rule}  ${text}`);
    const left = found.length - listed.length;
    return [
        'lint: a problem on a line this commit changes: nothing sent, nothing committed:',
        ...listed,
        ...(left ? [`    and ${left} more`] : []),
        'fix it, or see all of a file with: yarn eslint <file>',
    ].join('\n');
}

/** A check that first asks `refusalOf({ paths })` and, when it answers, stops there: `check` never runs. */
export function lintFirst(check, refusalOf) {
    return target => {
        const reason = refusalOf(target);
        if (reason !== undefined) return { passed: false, reason };
        return check(target);
    };
}

/** ESLint's JSON read into problems (`file` relative to `cwd`), or why it could not be run. */
function readReport(run, cwd) {
    /* ESLint exits 1 when it found errors; the JSON is on stdout all the same */
    if (run.status !== 0 && run.status !== 1)
        return { kind: 'failed', reason: `exit ${run.status}: ${String(run.stderr).trim()}` };
    let report;
    try {
        report = JSON.parse(String(run.stdout));
    } catch (error) {
        /* Reported: the caller refuses the commit, saying the lint could not be read */
        return { kind: 'failed', reason: `no JSON from ESLint (${error.message})` };
    }
    return {
        kind: 'linted',
        problems: report.flatMap(({ filePath, messages }) =>
            messages.map(({ line = 1, endLine = line, ruleId, severity, message }) => ({
                file: path.relative(cwd, filePath),
                line,
                endLine,
                rule: ruleId ?? 'syntax',
                severity,
                text: message,
            })),
        ),
    };
}

/** The ESLint command's start: without type information when the repo has the untyped config (REMOTE-49). */
function eslintArgs(cwd) {
    const config = existsSync(path.join(cwd, UNTYPED_CONFIG)) ? ['--config', UNTYPED_CONFIG] : [];
    return ['eslint', '--format', 'json', '--no-warn-ignored', ...config];
}

/**
 * ESLint over `files`, read into problems. `spawn(cmd, args, options)` gives
 * `{ status, stdout, stderr }`. Without type information when the repo has
 * `tools/eslint-untyped.config.mjs` (REMOTE-49): a few files cost a TypeScript service otherwise.
 */
export function eslintLint(spawn, cwd) {
    return files => {
        const run = spawn('yarn', [...eslintArgs(cwd), '--', ...files], {
            cwd,
            encoding: 'utf8',
            maxBuffer: MAX_BUFFER_BYTES,
        });
        return readReport(run, cwd);
    };
}

/** ESLint over `text` as the file `file` (HEAD's copy of it), read into problems. */
export function eslintLintText(spawn, cwd) {
    return (file, text) => {
        const run = spawn('yarn', [...eslintArgs(cwd), '--stdin', '--stdin-filename', file], {
            cwd,
            encoding: 'utf8',
            maxBuffer: MAX_BUFFER_BYTES,
            input: text,
        });
        return readReport(run, cwd);
    };
}
