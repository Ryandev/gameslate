import { spawnSync } from 'node:child_process';
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { ESLint } from 'eslint';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkAndCommit, newLintProblems } from '../tools/check-and-commit.mjs';
import {
    changedRanges,
    eslintLint,
    eslintLintText,
    lintFirst,
    lintRefusal,
    renamedFiles,
    type LintResult,
    type LintRun,
    type Problem,
} from '../tools/new-lint-problems.mjs';

/*
 * REMOTE-48, REMOTE-49 (docs/specs/remote-check.md (in the core repo)): ESLint runs here on the named files before a
 * remote check sends anything. The same file is the core's `tests/new-lint-problems.test.ts` and the
 * plugin template's `plugin/new-lint-problems.test.ts`; the template test fails when they differ.
 * ESLint and git are made up: each test gives the problems and the diff, but for the tests that lint
 * real files through the shipped config.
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

/** A whole-function or whole-file problem, its message carrying the count ESLint measured. */
const tooLong = (rule: string, count: number, line = 11): Problem => ({
    ...problem('a.ts', line, rule),
    text: `Too many lines (${count}). Maximum allowed is 80.`,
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

const read = (diff: string): { kind: 'read'; diff: string } => ({ kind: 'read', diff });
const NO_PROBLEMS: LintResult = { kind: 'linted', problems: [] };

/* what lintRefusal is given that a test is not about: every file is on disk, and HEAD's copy is clean */
const quiet = {
    exists: () => true,
    lintHead: (): LintResult => NO_PROBLEMS,
    readDiff: () => read(''),
    isNewFile: () => false,
};

interface RefusalOptions {
    paths?: string[];
    diff?: string;
    isNew?: boolean;
    atHead?: Problem[];
}

const refusal = (problems: Problem[], options: RefusalOptions = {}) => {
    const { paths = ['a.ts'], diff = DIFF, isNew = false, atHead = [] } = options;
    return lintRefusal({
        ...quiet,
        paths,
        lint: linter(problems).lint,
        readDiff: () => read(diff),
        isNewFile: () => isNew,
        lintHead: () => ({ kind: 'linted', problems: atHead }),
    });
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
        const message = refusal([problem('b.ts', 300)], { paths: ['b.ts'], diff: '', isNew: true });
        expect(message).toContain('b.ts:300');
    });

    it('REMOTE-48: only the named .ts, .tsx and .mjs files are linted; with none, nothing runs', () => {
        const { asked, lint } = linter([]);
        const paths = ['a.ts', 'b.tsx', 'c.mjs', 'd.json', 'e.md'];
        lintRefusal({ ...quiet, paths, lint });
        expect(asked).toEqual([['a.ts', 'b.tsx', 'c.mjs']]);
        lintRefusal({ ...quiet, paths: ['d.json'], lint });
        expect(asked).toHaveLength(1);
    });

    it('REMOTE-48: a file deleted or renamed away is not linted, never refused', () => {
        const { asked, lint } = linter([]);
        const exists = (file: string) => file !== 'gone.ts';
        expect(lintRefusal({ ...quiet, paths: ['gone.ts', 'a.ts'], lint, exists })).toBeUndefined();
        expect(asked).toEqual([['a.ts']]);
        lintRefusal({ ...quiet, paths: ['gone.ts'], lint, exists });
        expect(asked).toHaveLength(1);
    });

    it('REMOTE-48: a file named as ./tools/x.mjs is the file git calls tools/x.mjs', () => {
        const { asked, lint } = linter([problem('tools/x.mjs', 5)]);
        const message = lintRefusal({
            ...quiet,
            paths: ['./tools/x.mjs'],
            lint,
            isNewFile: file => file === 'tools/x.mjs',
        });
        expect(asked).toEqual([['tools/x.mjs']]);
        expect(message).toContain('tools/x.mjs:5');
    });

    it('REMOTE-49: ESLint failing to run refuses and says why, never passes', () => {
        const lint: LintRun = () => ({ kind: 'failed', reason: 'exit 2: no config' });
        const message = lintRefusal({
            ...quiet,
            paths: ['a.ts'],
            lint,
            readDiff: () => read(DIFF),
        });
        expect(message).toContain('exit 2: no config');
    });

    it('REMOTE-49: a git diff that fails is said, never read as nothing changed', () => {
        const { lint } = linter([problem('a.ts', 11)]);
        const message = lintRefusal({
            ...quiet,
            paths: ['a.ts'],
            lint,
            readDiff: () => ({ kind: 'failed', reason: 'fatal: bad revision HEAD' }),
        });
        expect(message).toContain('fatal: bad revision HEAD');
        expect(message).toContain('nothing sent');
    });

    it('REMOTE-48: an edit inside a function or file that was already too long goes through', () => {
        const now = [tooLong('max-lines-per-function', 92), tooLong('max-lines', 431, 12)];
        const before = [tooLong('max-lines-per-function', 90), tooLong('max-lines', 430, 12)];
        expect(refusal(now, { atHead: before })).toBeUndefined();
    });

    it('REMOTE-48: an edit that makes a short function or file too long is refused', () => {
        const message = refusal([tooLong('max-lines-per-function', 81)]);
        expect(message).toContain('a.ts:11  max-lines-per-function');
        expect(refusal([tooLong('max-lines', 401)])).toContain('a.ts:11  max-lines');
    });

    it('REMOTE-48: a second too-long function beside an old one is refused', () => {
        const message = refusal(
            [tooLong('max-lines-per-function', 90), tooLong('max-lines-per-function', 95, 12)],
            { atHead: [tooLong('max-lines-per-function', 90)] },
        );
        expect(message).toContain('a.ts:12  max-lines-per-function');
    });

    it('REMOTE-48: every other rule stays by its line, HEAD having had the same problem or not', () => {
        const old = problem('a.ts', 11, 'id-length');
        expect(refusal([old], { atHead: [old] })).toContain('a.ts:11  id-length');
    });

    it('REMOTE-48: HEAD’s copy is linted only for a file that has a whole-function or whole-file problem', () => {
        const headAsked: string[] = [];
        const lintHead = (file: string): LintResult => {
            headAsked.push(file);
            return NO_PROBLEMS;
        };
        const lintWith = (problems: Problem[]) =>
            lintRefusal({
                ...quiet,
                paths: ['a.ts'],
                lint: linter(problems).lint,
                readDiff: () => read(DIFF),
                lintHead,
            });
        lintWith([problem('a.ts', 11)]);
        expect(headAsked).toEqual([]);
        lintWith([tooLong('max-lines', 401)]);
        expect(headAsked).toEqual(['a.ts']);
    });

    it('REMOTE-49: HEAD’s copy failing to lint refuses and says why', () => {
        const message = lintRefusal({
            ...quiet,
            paths: ['a.ts'],
            lint: linter([tooLong('max-lines', 401)]).lint,
            readDiff: () => read(DIFF),
            lintHead: () => ({ kind: 'failed', reason: 'exit 2: head broke' }),
        });
        expect(message).toContain('exit 2: head broke');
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

/* this very file, as the repo sees it: `tests/` in the core, `plugin/` in a plugin repo */
const FILE = path
    .relative(ROOT, fileURLToPath(import.meta.url))
    .split(path.sep)
    .join('/');

describe('check-and-commit’s own lint of the named files', () => {
    /* git and yarn made up: a diff against HEAD, ESLint's JSON, and HEAD lacking the files `missing` */
    function fakeSpawn(messages: object[], missing: string[] = []) {
        const calls: string[] = [];
        const spawn = (cmd: string, args: readonly string[]) => {
            calls.push([cmd, ...args].join(' '));
            if (cmd === 'yarn') {
                const report = [{ filePath: path.join(process.cwd(), FILE), messages }];
                return { status: 1, stdout: JSON.stringify(report), stderr: '' };
            }
            if (args[0] === 'diff')
                return { status: 0, stdout: DIFF.replaceAll('a.ts', FILE), stderr: '' };
            const absent = missing.some(file => args.at(-1) === `HEAD:./${file}`);
            return { status: absent ? 128 : 0, stdout: '', stderr: '' };
        };
        return { calls, spawn };
    }

    it('REMOTE-48: reads the diff against HEAD and ESLint, and refuses on a changed line', () => {
        const { calls, spawn } = fakeSpawn([
            { line: 11, ruleId: 'id-length', severity: 1, message: 'too short' },
        ]);
        expect(newLintProblems({ paths: [FILE] }, spawn)).toContain(`${FILE}:11  id-length`);
        expect(
            calls.some(call => call.startsWith('git diff -M ') && call.endsWith(' HEAD --')),
        ).toBe(true);
    });

    it('REMOTE-48: an old warning, or a file only old warnings are in, goes through', () => {
        const { spawn } = fakeSpawn([{ line: 25, ruleId: 'id-length', severity: 1, message: 'x' }]);
        expect(newLintProblems({ paths: [FILE] }, spawn)).toBeUndefined();
    });

    it('REMOTE-48: a file HEAD has not got is all new', () => {
        const { spawn } = fakeSpawn(
            [{ line: 25, ruleId: 'id-length', severity: 1, message: 'x' }],
            [FILE],
        );
        expect(newLintProblems({ paths: [FILE] }, spawn)).toContain(`${FILE}:25`);
    });

    it('REMOTE-49: a git diff that exits non-zero refuses with git’s words', () => {
        const spawn = (cmd: string, args: readonly string[]) => {
            if (cmd === 'yarn') {
                const report = [
                    {
                        filePath: path.join(process.cwd(), FILE),
                        messages: [{ line: 11, ruleId: 'id-length', severity: 1, message: 'm' }],
                    },
                ];
                return { status: 1, stdout: JSON.stringify(report), stderr: '' };
            }
            if (args[0] === 'diff') return { status: 128, stdout: '', stderr: 'fatal: no HEAD' };
            return { status: 0, stdout: '', stderr: '' };
        };
        expect(newLintProblems({ paths: [FILE] }, spawn)).toContain('fatal: no HEAD');
    });

    it('REMOTE-48: a problem of HEAD’s own is read from HEAD, with ESLint given its text on stdin', () => {
        const calls: { cmd: string; args: readonly string[]; input?: unknown }[] = [];
        const long = (count: number) => ({
            line: 11,
            ruleId: 'max-lines',
            severity: 1,
            message: `File has too many lines (${count}). Maximum allowed is 400.`,
        });
        const spawn = (cmd: string, args: readonly string[], options?: { input?: unknown }) => {
            calls.push({ cmd, args, input: options?.input });
            if (cmd === 'yarn') {
                const messages = args.includes('--stdin') ? [long(430)] : [long(431)];
                const report = [{ filePath: path.join(process.cwd(), FILE), messages }];
                return { status: 1, stdout: JSON.stringify(report), stderr: '' };
            }
            if (args[0] === 'diff')
                return { status: 0, stdout: DIFF.replaceAll('a.ts', FILE), stderr: '' };
            if (args[0] === 'show') return { status: 0, stdout: 'the HEAD text', stderr: '' };
            return { status: 0, stdout: '', stderr: '' };
        };
        const file = FILE;
        expect(newLintProblems({ paths: [file] }, spawn)).toBeUndefined();
        const headLint = calls.find(call => call.args.includes('--stdin'));
        expect(headLint?.input).toBe('the HEAD text');
        expect(headLint?.args).toContain(file);
    });

    it('REMOTE-48: a file gone from the disk is not handed to ESLint', () => {
        const calls: string[] = [];
        const spawn = (cmd: string, args: readonly string[]) => {
            calls.push([cmd, ...args].join(' '));
            return { status: 0, stdout: '', stderr: '' };
        };
        expect(newLintProblems({ paths: ['tests/deleted-by-1649f.ts'] }, spawn)).toBeUndefined();
        expect(calls.some(call => call.startsWith('yarn'))).toBe(false);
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

    /* Real files of each area through the shipped config: a rule that cannot run without types shows
     * only when a file it covers is linted, never in the resolved options. */
    const isCore = existsSync(path.join(ROOT, 'packages/daemon/src'));
    const realFiles = [
        path.relative(ROOT, fileURLToPath(import.meta.url)),
        ...[
            'packages/daemon/src/assets/stamps.ts',
            'packages/web/src/App.tsx',
            'packages/sdk/src/index.ts',
        ].filter(file => existsSync(path.join(ROOT, file))),
    ];

    it('REMOTE-49: a real daemon, web and sdk file lints through the shipped config to a report', async () => {
        expect(realFiles.length).toBeGreaterThan(isCore ? 3 : 0);
        const eslint = new ESLint({ cwd: ROOT, overrideConfigFile: untypedConfig });
        for (const file of realFiles) {
            const text = `${readFileSync(path.join(ROOT, file), 'utf8')}\n/* one more comment */\n`;
            const [report] = await eslint.lintText(text, { filePath: path.join(ROOT, file) });
            expect(report?.messages.filter(message => message.fatal)).toEqual([]);
        }
    }, 120_000);

    it('REMOTE-49: the command line exits 0 or 1 on a real daemon file, never 2 (could not be run)', () => {
        const file = 'packages/daemon/src/assets/stamps.ts';
        if (!isCore) return;
        const run = spawnSync(
            'yarn',
            [
                'eslint',
                '--config',
                'tools/eslint-untyped.config.mjs',
                '--format',
                'json',
                '--',
                file,
            ],
            { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
        );
        expect([0, 1]).toContain(run.status);
    }, 120_000);

    it('REMOTE-49: a disable comment for a rule that needs types is not reported unused', async () => {
        const eslint = new ESLint({ cwd: ROOT, overrideConfigFile: untypedConfig });
        const text = [
            '/* eslint-disable-next-line @typescript-eslint/no-floating-promises -- the PC runs this rule */',
            'Promise.resolve(1);',
            '',
        ].join('\n');
        const file = path.join(ROOT, 'tests/zz-untyped-disable.test.ts');
        const [report] = await eslint.lintText(text, { filePath: file });
        const unused = report?.messages.filter(message =>
            /Unused eslint-disable/.test(message.message),
        );
        expect(report).toBeDefined();
        expect(unused).toEqual([]);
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

    it('REMOTE-48: the text of a file is linted on stdin under the file’s own name', () => {
        let seen: { args: readonly string[]; input?: string } | undefined;
        const found = eslintLintText((_cmd, args, options) => {
            seen = { args, input: (options as { input?: string }).input };
            return { status: 0, stdout: '[]', stderr: '' };
        }, ROOT)('tools/x.mjs', 'const a = 1;');
        expect(found).toEqual({ kind: 'linted', problems: [] });
        expect(seen?.input).toBe('const a = 1;');
        expect(seen?.args).toEqual(
            expect.arrayContaining(['--stdin', '--stdin-filename', 'tools/x.mjs']),
        );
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

describe('a renamed file, as a diff -M says it', () => {
    const RENAMED = [
        'diff --git a/old.ts b/b.ts',
        'similarity index 90%',
        'rename from old.ts',
        'rename to b.ts',
        '--- a/old.ts',
        '+++ b/b.ts',
        '@@ -10 +10 @@',
        '-x',
        '+y',
        'diff --git a/same.ts b/moved.ts',
        'similarity index 100%',
        'rename from same.ts',
        'rename to moved.ts',
        '',
    ].join('\n');

    it('REMOTE-48: the renames in a diff are read, new path to old, pure ones too', () => {
        expect(renamedFiles(RENAMED)).toEqual(
            new Map([
                ['b.ts', 'old.ts'],
                ['moved.ts', 'same.ts'],
            ]),
        );
    });

    it('REMOTE-48: a pure rename is not a new file, so an old problem in it goes through', () => {
        const message = refusal([problem('moved.ts', 4)], {
            paths: ['moved.ts'],
            diff: RENAMED,
            isNew: true,
        });
        expect(message).toBeUndefined();
    });

    it('REMOTE-48: a renamed file’s too-long function is measured against HEAD’s copy under its old name', () => {
        const asked: string[][] = [];
        const lintHead = (file: string, headPath: string): LintResult => {
            asked.push([file, headPath]);
            return { kind: 'linted', problems: [{ ...tooLong('max-lines', 431), file: 'b.ts' }] };
        };
        const message = lintRefusal({
            ...quiet,
            paths: ['b.ts'],
            lint: linter([{ ...tooLong('max-lines', 432, 10), file: 'b.ts' }]).lint,
            readDiff: () => read(RENAMED),
            isNewFile: () => true,
            lintHead,
        });
        expect(asked).toEqual([['b.ts', 'old.ts']]);
        expect(message).toBeUndefined();
    });
});

describe('a renamed file, in a real repo through real git and ESLint', () => {
    const require = createRequire(import.meta.url);
    const ESLINT_BIN = path.join(
        path.dirname(require.resolve('eslint/package.json')),
        'bin',
        'eslint.js',
    );
    const OLD_WARNING = 'var old = 1;';
    const BODY = ['const a = 1;', 'const b = 2;', 'const c = 3;', OLD_WARNING, 'const d = 4;'];

    /* Git's own variables name a repo, a work tree and an index: inside a commit hook of a linked worktree they name the
     * developer's repo, and a scratch repo that inherited them would commit there. None reaches a scratch repo. */
    const withoutGitVariables = (env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv =>
        Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('GIT_')));

    /* `yarn eslint` run as this repo's own ESLint, so a scratch repo needs no install */
    const spawn = (cmd: string, args: readonly string[], options: { env?: NodeJS.ProcessEnv }) => {
        const clean = { ...options, env: withoutGitVariables(options.env) };
        return cmd === 'yarn'
            ? spawnSync(process.execPath, [ESLINT_BIN, ...args.slice(1)], clean)
            : spawnSync(cmd, [...args], clean);
    };

    function scratchRepo(): string {
        const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'mabel-test-rename-')));
        const git = (...args: string[]) => {
            const run = spawnSync('git', ['-C', dir, ...args], {
                encoding: 'utf8',
                env: {
                    ...withoutGitVariables(),
                    GIT_AUTHOR_NAME: 'test',
                    GIT_AUTHOR_EMAIL: 'test@example.com',
                    GIT_COMMITTER_NAME: 'test',
                    GIT_COMMITTER_EMAIL: 'test@example.com',
                },
            });
            expect(run.status, run.stderr).toBe(0);
        };
        git('init', '-q');
        writeFileSync(
            path.join(dir, 'eslint.config.mjs'),
            "export default [{ rules: { 'no-var': 'warn' } }];\n",
        );
        writeFileSync(path.join(dir, 'old-name.mjs'), `${BODY.join('\n')}\n`);
        git('add', '.');
        git('commit', '-q', '-m', 'first');
        git('mv', 'old-name.mjs', 'new-name.mjs');
        return dir;
    }

    it('REMOTE-48: a file renamed with an old warning in it goes through', () => {
        const cwd = scratchRepo();
        try {
            /* the committer names the new path, and usually the old one as well */
            expect(newLintProblems({ paths: ['new-name.mjs'], cwd }, spawn)).toBeUndefined();
            expect(
                newLintProblems({ paths: ['old-name.mjs', 'new-name.mjs'], cwd }, spawn),
            ).toBeUndefined();
        } finally {
            rmSync(cwd, { recursive: true, force: true });
        }
    });

    it('REMOTE-48: a renamed file with a new warning on a changed line is refused, by its new path', () => {
        const cwd = scratchRepo();
        try {
            writeFileSync(
                path.join(cwd, 'new-name.mjs'),
                `${[...BODY, 'var fresh = 5;'].join('\n')}\n`,
            );
            const message = newLintProblems({ paths: ['new-name.mjs'], cwd }, spawn);
            expect(message).toContain('new-name.mjs:6  no-var');
            expect(message).not.toContain('new-name.mjs:4');
        } finally {
            rmSync(cwd, { recursive: true, force: true });
        }
    });
    it('REMOTE-48: git variables naming another repo (a commit hook of a linked worktree) reach no scratch repo, and that repo is left untouched', () => {
        const other = realpathSync(mkdtempSync(path.join(tmpdir(), 'mabel-test-other-')));
        const inOther = (...args: string[]) =>
            spawnSync('git', ['-C', other, ...args], {
                encoding: 'utf8',
                env: withoutGitVariables(),
            });
        expect(inOther('init', '-q').status).toBe(0);
        const saved = { dir: process.env.GIT_DIR, tree: process.env.GIT_WORK_TREE };
        process.env.GIT_DIR = path.join(other, '.git');
        process.env.GIT_WORK_TREE = other;
        let cwd = '';
        try {
            cwd = scratchRepo();
            expect(newLintProblems({ paths: ['new-name.mjs'], cwd }, spawn)).toBeUndefined();
        } finally {
            const restore = (name: string, value: string | undefined) => {
                if (value === undefined) delete process.env[name];
                else process.env[name] = value;
            };
            restore('GIT_DIR', saved.dir);
            restore('GIT_WORK_TREE', saved.tree);
            if (cwd) rmSync(cwd, { recursive: true, force: true });
        }
        /* no commit, and nothing staged or added, in the repo the variables named */
        expect(inOther('rev-parse', '--verify', '-q', 'HEAD').status).not.toBe(0);
        expect(inOther('status', '--porcelain').stdout).toBe('');
        rmSync(other, { recursive: true, force: true });
    });
});
