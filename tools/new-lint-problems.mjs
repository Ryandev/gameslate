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

/** Whether a problem (`file`, `line`, `endLine`) touches a line `changed` (from `changedRanges`) lists. */
export function onChangedLine({ file, line, endLine }, changed) {
    return (changed.get(file) ?? []).some(([first, last]) => line <= last && endLine >= first);
}

/**
 * The refusal for the named files, or undefined when none brings a problem. `lint(files)` answers
 * `{ kind: 'linted', problems }` or `{ kind: 'failed', reason }`; `readDiff(files)` is
 * `git diff -U0` of them against HEAD; `isNewFile(file)` says HEAD lacks it (all of it is new).
 */
export function lintRefusal({ paths, lint, readDiff, isNewFile }) {
    const files = paths.filter(file => LINTABLE.test(file));
    if (files.length === 0) return undefined;
    const linted = lint(files);
    if (linted.kind === 'failed')
        return `lint: ESLint could not be run on the named files (${linted.reason}): nothing sent, nothing committed`;
    if (linted.problems.length === 0) return undefined;
    const changed = changedRanges(readDiff(files));
    for (const file of files) if (isNewFile(file)) changed.set(file, [[1, Infinity]]);
    const found = linted.problems.filter(problem => onChangedLine(problem, changed));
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

/**
 * ESLint over `files`, read into problems (`file` relative to `cwd`). `spawn(cmd, args, options)`
 * gives `{ status, stdout, stderr }`. Without type information when the repo has
 * `tools/eslint-untyped.config.mjs` (REMOTE-49): a few files cost a TypeScript service otherwise.
 */
export function eslintLint(spawn, cwd) {
    return files => {
        const config = existsSync(path.join(cwd, UNTYPED_CONFIG))
            ? ['--config', UNTYPED_CONFIG]
            : [];
        const run = spawn(
            'yarn',
            ['eslint', '--format', 'json', '--no-warn-ignored', ...config, '--', ...files],
            { cwd, encoding: 'utf8', maxBuffer: MAX_BUFFER_BYTES },
        );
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
    };
}
