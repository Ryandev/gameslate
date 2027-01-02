import { ESLint } from 'eslint';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkAndCommit, newLintProblems } from '../tools/check-and-commit.mjs';
import {
    changedRanges,
    eslintLint,
    lintFirst,
    lintRefusal,
    type LintRun,
    type Problem,
} from '../tools/new-lint-problems.mjs';

/*
 * REMOTE-48, REMOTE-49 (docs/specs/remote-check.md (in the core repo)): ESLint runs here on the named files before a
 * remote check sends anything. The same file is the core's `tests/new-lint-problems.test.ts` and the
 * plugin template's `plugin/new-lint-problems.test.ts`; the template test fails when they differ.
 * ESLint and git are made up: each test gives the problems and the diff.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* a diff of a.ts with lines 10 to 12 changed and line 40 added, as `git diff -U0` writes it */
const DIFF = [
    'diff --git a/a.ts b/a.ts',
    '--- a/a.ts',
    '+++ b/a.ts',
    '@@ -10,0 +10,3 @@ context',
    '+one',
    '+two',
    '+three',
    '@@ -39 +40 @@',
    '-old',
    '+new',
    '',
].join('\n');

const problem = (file: string, line: number, rule = 'id-length', severity = 1): Problem => ({
    file,
    line,
    endLine: line,
    rule,
    severity,
    text: `says ${rule}`,
});

/** A lint run that answers `problems`, and notes which files it was asked about. */
function linter(problems: Problem[]) {
    const asked: string[][] = [];
    const lint: LintRun = files => {
        asked.push([...files]);
        return { kind: 'linted', problems };
    };
    return { asked, lint };
}

const refusal = (problems: Problem[], paths = ['a.ts'], diff = DIFF, isNew = false) => {
    const { lint } = linter(problems);
    return lintRefusal({ paths, lint, readDiff: () => diff, isNewFile: () => isNew });
};

describe('changed lines', () => {
    it('REMOTE-48: reads each file’s added and changed line ranges from a zero-context diff', () => {
        expect(changedRanges(DIFF).get('a.ts')).toEqual([
            [10, 12],
            [40, 40],
        ]);
    });
});

describe('the lint before a remote check', () => {
    it('REMOTE-48: a new warning on a changed line is refused, naming file, line and rule', () => {
        const message = refusal([problem('a.ts', 11, 'max-lines-per-function')]);
        expect(message).toContain('a.ts:11');
        expect(message).toContain('max-lines-per-function');
        expect(message).toContain('nothing sent');
    });

    it('REMOTE-48: an error on a changed line is refused too', () => {
        expect(refusal([problem('a.ts', 40, 'no-eval', 2)])).toContain('a.ts:40  no-eval');
    });

    it('REMOTE-48: a file with only old warnings goes through', () => {
        expect(refusal([problem('a.ts', 1), problem('a.ts', 20, 'complexity')])).toBeUndefined();
    });

    it('REMOTE-48: an error on a line the commit leaves alone does not refuse', () => {
        expect(refusal([problem('a.ts', 25, 'no-eval', 2)])).toBeUndefined();
    });

    it('REMOTE-48: a file HEAD lacks is all new, so any problem in it refuses', () => {
        const message = refusal([problem('b.ts', 300)], ['b.ts'], '', true);
        expect(message).toContain('b.ts:300');
    });

    it('REMOTE-48: only the named .ts, .tsx and .mjs files are linted; with none, nothing runs', () => {
        const { asked, lint } = linter([]);
        const paths = ['a.ts', 'b.tsx', 'c.mjs', 'd.json', 'e.md'];
        lintRefusal({ paths, lint, readDiff: () => '', isNewFile: () => false });
        expect(asked).toEqual([['a.ts', 'b.tsx', 'c.mjs']]);
        lintRefusal({ paths: ['d.json'], lint, readDiff: () => '', isNewFile: () => false });
        expect(asked).toHaveLength(1);
    });

    it('REMOTE-49: ESLint failing to run refuses and says why, never passes', () => {
        const lint: LintRun = () => ({ kind: 'failed', reason: 'exit 2: no config' });
        const message = lintRefusal({
            paths: ['a.ts'],
            lint,
            readDiff: () => DIFF,
            isNewFile: () => false,
        });
        expect(message).toContain('exit 2: no config');
    });

    it('REMOTE-48: a refused lint sends nothing and commits nothing; a clean one goes on', () => {
        const checked: string[] = [];
        const inner = () => {
            checked.push('sent');
            return { passed: true as const };
        };
        const run = () => 0;
        const git = { readTree: () => undefined, readHead: () => undefined };
        const dirty = lintFirst(inner, () => 'a.ts:11  id-length');
        expect(
            checkAndCommit({ message: 'm', paths: ['a.ts'], check: dirty }, run, git, () => true),
        ).toEqual({ committed: false, reason: 'a.ts:11  id-length' });
        expect(checked).toEqual([]);
        const clean = lintFirst(inner, () => undefined);
        expect(
            checkAndCommit({ message: 'm', paths: ['a.ts'], check: clean }, run, git, () => true),
        ).toEqual({ committed: true });
        expect(checked).toEqual(['sent']);
    });
});

describe('check-and-commit’s own lint of the named files', () => {
    /* git and yarn made up: a diff against HEAD, ESLint's JSON, and HEAD lacking the files `missing` */
    function fakeSpawn(messages: object[], missing: string[] = []) {
        const calls: string[] = [];
        const spawn = (cmd: string, args: readonly string[]) => {
            calls.push([cmd, ...args].join(' '));
            if (cmd === 'yarn') {
                const report = [{ filePath: path.join(process.cwd(), 'a.ts'), messages }];
                return { status: 1, stdout: JSON.stringify(report), stderr: '' };
            }
            if (args[0] === 'diff') return { status: 0, stdout: DIFF, stderr: '' };
            const absent = missing.some(file => args.at(-1) === `HEAD:./${file}`);
            return { status: absent ? 128 : 0, stdout: '', stderr: '' };
        };
        return { calls, spawn };
    }

    it('REMOTE-48: reads the diff against HEAD and ESLint, and refuses on a changed line', () => {
        const { calls, spawn } = fakeSpawn([
            { line: 11, ruleId: 'id-length', severity: 1, message: 'too short' },
        ]);
        expect(newLintProblems({ paths: ['a.ts'] }, spawn)).toContain('a.ts:11  id-length');
        expect(calls.some(call => /^git diff .* HEAD -- a\.ts$/.test(call))).toBe(true);
    });

    it('REMOTE-48: an old warning, or a file only old warnings are in, goes through', () => {
        const { spawn } = fakeSpawn([{ line: 25, ruleId: 'id-length', severity: 1, message: 'x' }]);
        expect(newLintProblems({ paths: ['a.ts'] }, spawn)).toBeUndefined();
    });

    it('REMOTE-48: a file HEAD has not got is all new', () => {
        const { spawn } = fakeSpawn(
            [{ line: 25, ruleId: 'id-length', severity: 1, message: 'x' }],
            ['a.ts'],
        );
        expect(newLintProblems({ paths: ['a.ts'] }, spawn)).toContain('a.ts:25');
    });
});

describe('ESLint as run here', () => {
    const untypedConfig = path.join(ROOT, 'tools/eslint-untyped.config.mjs');

    it('REMOTE-49: the config it runs gives a .ts file no type information', async () => {
        const eslint = new ESLint({ cwd: ROOT, overrideConfigFile: untypedConfig });
        interface Resolved {
            languageOptions?: { parserOptions?: Record<string, unknown> };
            rules?: Record<string, unknown>;
        }
        const config: Resolved | undefined = await eslint.calculateConfigForFile(
            path.join(ROOT, 'tests/x.test.ts'),
        );
        expect(config).toBeDefined();
        const parserOptions = config?.languageOptions?.parserOptions ?? {};
        expect(parserOptions.projectService).toBeFalsy();
        expect(parserOptions.project).toBeFalsy();
        /* still the repo's own rules */
        expect(Object.keys(config?.rules ?? {}).length).toBeGreaterThan(0);
    });

    it('REMOTE-49: a run that exits 2, or prints no JSON, is a failure with its reason', () => {
        const crashed = eslintLint(
            () => ({ status: 2, stdout: '', stderr: 'no config' }),
            ROOT,
        )(['a.ts']);
        expect(crashed).toEqual({ kind: 'failed', reason: expect.stringContaining('no config') });
        const garbled = eslintLint(
            () => ({ status: 1, stdout: 'oops', stderr: '' }),
            ROOT,
        )(['a.ts']);
        expect(garbled.kind).toBe('failed');
    });

    it('REMOTE-48: it reads ESLint’s JSON into file, line, rule and severity, files relative to the folder', () => {
        const json = JSON.stringify([
            {
                filePath: path.join(ROOT, 'tests/x.ts'),
                messages: [
                    { line: 3, endLine: 5, ruleId: 'complexity', severity: 1, message: 'too much' },
                    { line: 1, ruleId: null, severity: 2, message: 'Parsing error' },
                ],
            },
        ]);
        const found = eslintLint(() => ({ status: 1, stdout: json, stderr: '' }), ROOT)(['x.ts']);
        expect(found).toEqual({
            kind: 'linted',
            problems: [
                {
                    file: 'tests/x.ts',
                    line: 3,
                    endLine: 5,
                    rule: 'complexity',
                    severity: 1,
                    text: 'too much',
                },
                {
                    file: 'tests/x.ts',
                    line: 1,
                    endLine: 1,
                    rule: 'syntax',
                    severity: 2,
                    text: 'Parsing error',
                },
            ],
        });
    });
});
