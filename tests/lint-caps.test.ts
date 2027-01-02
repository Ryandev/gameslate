import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/* tools/lint-caps.mjs over a made-up repo whose `eslint` answers two warnings for packages/web and
 * none elsewhere (or what FOUND says), notes when it starts and ends, and crashes when told to */

const TOOL = path.resolve(import.meta.dirname, '../tools/lint-caps.mjs');
const AREAS = ['packages/sdk', 'packages/web', 'tools', 'tests'];
/* areas this repo has no folder for: capped all the same */
const NOT_HERE = ['packages/sources', 'packages/drive', 'packages/daemon', 'scripts', 'deploy'];
const NONE_APART = { 'no-nested-ternary': 0, 'id-length': 0, 'mabel/short-name': 0 };
const CAPS = Object.fromEntries(
    [...AREAS, ...NOT_HERE].map(area => [area, { errors: 0, warnings: 2, rules: NONE_APART }]),
);

interface Problem {
    file: string;
    line: number;
    rule: string;
    severity?: number;
}

const ESLINT = `#!${process.execPath}
const fs = require('node:fs');
const area = process.argv.at(-1);
const note = what => fs.appendFileSync('ran.txt', what + ' ' + area + '\\n');
note('start');
if (process.env.CRASH === area) { console.log('[]'); console.error('no config'); process.exit(2); }
/* until another area has started, or long enough to know none will */
const until = performance.now() + Number(process.env.HOLD_MS ?? 0);
while (performance.now() < until && fs.readFileSync('ran.txt', 'utf8').split('start').length < 3);
note('end');
const over = process.env.ERRORS === area;
const old = { file: 'packages/web/old.ts', line: 1, rule: 'complexity' };
const found = process.env.FOUND
    ? JSON.parse(process.env.FOUND).filter(problem => problem.file.startsWith(area + '/'))
    : [
          ...(area === 'packages/web' ? [old, old] : []),
          ...(over ? [{ file: area + '/bad.ts', line: 1, rule: 'no-eval', severity: 2 }] : []),
      ];
console.log(JSON.stringify(found.map(({ file, line, rule, severity = 1 }) => ({
    filePath: process.cwd() + '/' + file,
    messages: [{ line, endLine: line, ruleId: rule, severity, message: 'says ' + rule }],
}))));
process.exit(found.some(problem => problem.severity === 2) ? 1 : 0);
`;

let repo = '';
beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-lint-caps-'));
    for (const dir of [...AREAS, 'node_modules/.bin'])
        fs.mkdirSync(path.join(repo, dir), { recursive: true });
    fs.copyFileSync(TOOL, path.join(repo, 'tools/lint-caps.mjs'));
    fs.copyFileSync(
        path.join(path.dirname(TOOL), 'new-lint-problems.mjs'),
        path.join(repo, 'tools/new-lint-problems.mjs'),
    );
    fs.writeFileSync(path.join(repo, 'node_modules/.bin/eslint'), ESLINT, { mode: 0o755 });
    fs.writeFileSync(path.join(repo, 'lint-caps.json'), JSON.stringify(CAPS));
});
/* a worker the run killed may still be writing as the folder is removed (ENOTEMPTY, seen on CI five times on 2026-12-31): remove it again a few times */
afterEach(() => fs.rmSync(repo, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

const lintCaps = (args: string[], env: Record<string, string> = {}) => {
    const result = spawnSync(process.execPath, [path.join(repo, 'tools/lint-caps.mjs'), ...args], {
        encoding: 'utf8',
        env: { PATH: process.env.PATH, ...env },
    });
    const ran = fs.existsSync(path.join(repo, 'ran.txt'))
        ? fs.readFileSync(path.join(repo, 'ran.txt'), 'utf8').trim().split('\n')
        : [];
    return { ...result, ran };
};

describe('yarn lint:caps', () => {
    it('lints one area at a time unless told otherwise', () => {
        const result = lintCaps([], { HOLD_MS: '50' });
        expect(result.status).toBe(0);
        expect(result.ran).toHaveLength(AREAS.length * 2);
        expect(result.ran.map(line => line.split(' ')[0])).toEqual(
            AREAS.flatMap(() => ['start', 'end']),
        );
    });

    it('--jobs 4 lints areas side by side, every one of them, and says the same in the same order', () => {
        const one = lintCaps([]);
        fs.rmSync(path.join(repo, 'ran.txt'));
        const four = lintCaps(['--jobs', '4'], { HOLD_MS: '20000' });
        expect(four.status).toBe(0);
        expect(four.stdout).toBe(one.stdout);
        expect(four.stdout).toMatch(/packages\/web +errors +0\/0 +warnings +2\/2 /);
        expect(four.ran.slice(0, 2).map(line => line.split(' ')[0])).toEqual(['start', 'start']);
        expect(four.ran.filter(line => line.startsWith('end')).sort()).toEqual(
            AREAS.map(area => `end ${area}`).sort(),
        );
    });

    it.each([['1'], ['4']])('--jobs %s fails on an area over its cap, whichever it is', jobs => {
        for (const area of AREAS) {
            const result = lintCaps(['--jobs', jobs], { ERRORS: area });
            expect(result.status).toBe(1);
            expect(result.stderr).toContain(`${area}: errors 1 > cap 0`);
        }
    });

    it.each([['1'], ['4']])("--jobs %s fails with ESLint's own words when it crashes", jobs => {
        const result = lintCaps(['--jobs', jobs], { CRASH: 'tests' });
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain('no config');
    });

    it.each(['0', 'x', '1.5'])('refuses --jobs %s', jobs => {
        const result = lintCaps(['--jobs', jobs]);
        expect(result.status).not.toBe(0);
        expect(result.ran).toEqual([]);
    });
});

describe('the rules counted apart (#1440)', () => {
    const short = (file: string, line: number): Problem => ({ file, line, rule: 'id-length' });
    const nested = (file: string, line: number): Problem => ({
        file,
        line,
        rule: 'no-nested-ternary',
    });
    const found = (...problems: Problem[]) => ({ FOUND: JSON.stringify(problems) });
    const writeCaps = (caps: unknown) =>
        fs.writeFileSync(path.join(repo, 'lint-caps.json'), JSON.stringify(caps));
    const webCaps = (web: object) => writeCaps({ ...CAPS, 'packages/web': web });
    const readWebCaps = () =>
        (
            JSON.parse(fs.readFileSync(path.join(repo, 'lint-caps.json'), 'utf8')) as Record<
                string,
                unknown
            >
        )['packages/web'];

    /* the hook this check can run in points every git call at the outer repo */
    const outsideGit = Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
    );
    const git = (...args: string[]) =>
        execFileSync(
            'git',
            ['-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
            { env: outsideGit, stdio: 'pipe' },
        );
    const writeWeb = (name: string, lines: string[]) =>
        fs.writeFileSync(path.join(repo, 'packages/web', name), `${lines.join('\n')}\n`);
    const commitAll = () => {
        git('add', 'packages');
        git('commit', '--quiet', '--no-verify', '-m', 'a commit');
    };

    it.each(['no-nested-ternary', 'id-length', 'mabel/short-name'])(
        '%s over its cap fails, with room left under every other cap',
        rule => {
            webCaps({
                errors: 0,
                warnings: 9,
                rules: { 'no-nested-ternary': 1, 'id-length': 1, 'mabel/short-name': 1 },
            });
            const one = { file: 'packages/web/a.ts', line: 1, rule };
            expect(lintCaps([], found(one)).status).toBe(0);
            const result = lintCaps([], found(one, one));
            expect(result.status).toBe(1);
            expect(result.stderr).toContain(`packages/web: ${rule} 2 > cap 1`);
        },
    );

    it('a fixed name makes no room for another kind of warning', () => {
        webCaps({ errors: 0, warnings: 0, rules: { ...NONE_APART, 'id-length': 5 } });
        const result = lintCaps(
            [],
            found({ file: 'packages/web/a.ts', line: 1, rule: 'complexity' }),
        );
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('packages/web: warnings 1 > cap 0');
    });

    it('--update lowers each of them, and raises none', () => {
        webCaps({
            errors: 0,
            warnings: 3,
            rules: { ...NONE_APART, 'no-nested-ternary': 4, 'id-length': 1 },
        });
        const names = [short('packages/web/a.ts', 1), short('packages/web/a.ts', 2)];
        const result = lintCaps(['--update'], found(nested('packages/web/a.ts', 3), ...names));
        expect(result.status).toBe(1);
        expect(readWebCaps()).toEqual({
            errors: 0,
            warnings: 0,
            rules: { ...NONE_APART, 'no-nested-ternary': 1, 'id-length': 1 },
        });
    });

    it('a caps file without them fails, and --update gives them their count', () => {
        webCaps({ errors: 0, warnings: 0 });
        const names = found(short('packages/web/a.ts', 1));
        const result = lintCaps([], names);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('packages/web: id-length has no cap');
        expect(lintCaps(['--update'], names).status).toBe(0);
        expect(readWebCaps()).toEqual({
            errors: 0,
            warnings: 0,
            rules: { ...NONE_APART, 'id-length': 1 },
        });
    });

    it('an area with no caps fails, until --update gives it its counts', () => {
        writeCaps(Object.fromEntries(Object.entries(CAPS).filter(([area]) => area !== 'tools')));
        const result = lintCaps([]);
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('tools has no caps');
        expect(result.stderr).not.toContain('packages/web has no caps');
        expect(lintCaps(['--update']).status).toBe(0);
        expect(lintCaps([]).status).toBe(0);
    });

    it('an empty caps file is the first run: it gets every count', () => {
        writeCaps({});
        expect(lintCaps([]).status).toBe(0);
        expect(readWebCaps()).toEqual({ errors: 0, warnings: 2, rules: NONE_APART });
    });

    describe('what is new is named', () => {
        const A = 'packages/web/a.ts';
        beforeEach(() => {
            git('init', '--quiet', '--initial-branch=main');
            writeWeb('a.ts', ['one', 'two', 'three']);
            commitAll();
            webCaps({ errors: 0, warnings: 0, rules: { ...NONE_APART, 'id-length': 1 } });
        });

        it('by file, line and rule on the lines not committed yet, and not the old one', () => {
            writeWeb('a.ts', ['one', 'two', 'changed']);
            const result = lintCaps([], found(short(A, 1), short(A, 3)));
            expect(result.stderr).toContain(
                'id-length 2 > cap 1; on lines changed since the last commit',
            );
            expect(result.stderr).toContain(`${A}:3  id-length  says id-length`);
            expect(result.stderr).not.toContain(`${A}:1 `);
        });

        it('in a file git does not track yet', () => {
            writeWeb('b.ts', ['one']);
            const result = lintCaps([], found(short(A, 1), short('packages/web/b.ts', 1)));
            expect(result.stderr).toContain('packages/web/b.ts:1  id-length');
            expect(result.stderr).not.toContain(`${A}:1 `);
        });

        it('on lines the branch has committed, from where it left origin/main', () => {
            git('update-ref', 'refs/remotes/origin/main', 'HEAD');
            writeWeb('a.ts', ['one', 'changed', 'three']);
            commitAll();
            writeWeb('c.ts', ['one']);
            commitAll();
            const result = lintCaps([], found(short(A, 1), short(A, 2)));
            expect(result.stderr).toContain('on lines changed since this branch left origin/main');
            expect(result.stderr).toContain(`${A}:2  id-length`);
            expect(result.stderr).not.toContain(`${A}:1 `);
        });

        it('in the last commit, on main itself', () => {
            writeWeb('a.ts', ['one', 'changed', 'three']);
            commitAll();
            git('update-ref', 'refs/remotes/origin/main', 'HEAD');
            const result = lintCaps([], found(short(A, 1), short(A, 2)));
            expect(result.stderr).toContain('on lines changed since the commit before the last');
            expect(result.stderr).toContain(`${A}:2  id-length`);
        });

        it('and with no origin/main to compare with, says that', () => {
            const none = lintCaps([], found(short(A, 1), short(A, 2)));
            expect(none.stderr).toContain('no origin/main to compare with');
            expect(none.stderr).not.toContain('none is on a changed line');
            /* some are found, and fewer than the cap is passed by */
            writeWeb('a.ts', ['one', 'two', 'changed']);
            const some = lintCaps([], found(short(A, 1), short(A, 2), short(A, 3)));
            expect(some.stderr).toContain(`${A}:3  id-length`);
            expect(some.stderr).toContain('no origin/main to compare with');
        });

        it('and says so when none is on a changed line', () => {
            git('update-ref', 'refs/remotes/origin/main', 'HEAD');
            const result = lintCaps([], found(short(A, 1), short(A, 2)));
            expect(result.status).toBe(1);
            expect(result.stderr).toContain('none is on a changed line');
            expect(result.stderr).toContain('yarn eslint packages/web');
        });

        it('and lists 20 at most, with how many are left', () => {
            writeWeb(
                'b.ts',
                Array.from({ length: 25 }, () => 'line'),
            );
            const many = Array.from({ length: 25 }, (_, index) =>
                short('packages/web/b.ts', index + 1),
            );
            const result = lintCaps([], found(...many));
            expect(result.stderr.match(/b\.ts:\d+/g)).toHaveLength(20);
            expect(result.stderr).toContain('and 5 more');
        });
    });
});
