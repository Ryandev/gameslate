import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    RECORD_FILE,
    gatedFiles,
    gatedProblems,
    isGated,
    run,
    recordOf,
    skippedLines,
    wantedVariables,
    workingTree,
} from '../tools/gated-tests.mjs';

/*
 * The tests that need a disc or a cartridge, and what a release asks of them (RELPAGE-17, 18,
 * `docs/specs/release-page.md` (in the core repo)).
 *
 * The same file is the core's `tests/gated-tests.test.ts` and the plugin template's
 * `plugin/gated-tests.test.ts`; the template test fails when they differ.
 */
const RELEASE_PAGE = path.resolve(import.meta.dirname, '../tools/release-page.mjs');
const outsideGit = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')),
);

let repo = '';
beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-gated-test-'));
});
afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true });
});

const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
        cwd: repo,
        env: outsideGit,
        encoding: 'utf8',
        stdio: 'pipe',
    });
const write = (file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
};
const commit = (subject: string, files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) write(file, text);
    git('add', '-A');
    git('commit', '-q', '-m', subject);
};

const DISC_TEST = 'plugin/red/disc.disc.test.ts';
/* put together here: the env-example test reads every variable the code names, this one's are made up */
const ENV = ['process', 'env'].join('.');
const SOURCE = `const disc = ${ENV}.RED_DISC_PATH;\nconst rom = ${ENV}['RED_ROM_PATH'];\n`;
const REPORT = {
    testResults: [
        {
            name: '/work/plugin/red/disc.disc.test.ts',
            assertionResults: [{ status: 'pending' }, { status: 'skipped' }],
        },
        {
            name: '/work/plugin/blue/x.cart.test.ts',
            assertionResults: [{ status: 'passed' }, { status: 'pending' }],
        },
        { name: '/work/plugin/red/plain.test.ts', assertionResults: [{ status: 'pending' }] },
    ],
};
/* the report's files by their source: the first two gate on something, the third doesn't */
const SOURCES: Record<string, string> = {
    [DISC_TEST]: SOURCE + 'describe.skipIf(!disc)("x", () => {});\n',
    'plugin/blue/x.cart.test.ts': 'it.runIf(rom)("x", () => {});\n',
    'plugin/red/plain.test.ts': 'it("x", () => {});\n',
};
const readSource = (file: string) => SOURCES[file] ?? '';

describe('what the check says of gated tests', () => {
    it('RELPAGE-19: a gated file is told by what it does, in each form, not by its name', () => {
        const yes = [
            'it.skipIf(!disc)("a", () => {});',
            'describe.runIf(rom)("a", () => {});',
            'const d = rom ? describe : describe.skip;',
            'const t = rom\n    ? it\n    : it.skip;',
        ];
        for (const source of yes)
            expect(isGated('plugin/snes/maps.test.ts', source), source).toBe(true);
        expect(isGated('plugin/snes/maps.test.ts', 'it("a", () => {});')).toBe(false);
        expect(isGated('plugin/snes/maps.test.ts', 'it.skip("a", () => {});')).toBe(false);
        /* the few that gate on something else belong to no game */
        for (const name of ['machine-paths', 'env-example', 'assets.sandbox'])
            expect(isGated(`plugin/snes/${name}.test.ts`, yes[0] ?? '')).toBe(false);
    });

    it('RELPAGE-17: names each gated file whose tests all skipped, and the variable names it wanted', () => {
        const files = gatedFiles(REPORT, '/work', readSource);
        expect(files.map(f => f.file)).toEqual([DISC_TEST, 'plugin/blue/x.cart.test.ts']);
        expect(wantedVariables(SOURCE)).toEqual(['RED_DISC_PATH', 'RED_ROM_PATH']);
        expect(skippedLines(files, () => SOURCE)).toEqual([
            `gated tests all skipped: ${DISC_TEST} (2 skipped): wanted RED_DISC_PATH, RED_ROM_PATH`,
            'gated tests partly skipped: plugin/blue/x.cart.test.ts (1 skipped, 1 passed): wanted RED_DISC_PATH, RED_ROM_PATH',
        ]);
    });

    it('RELPAGE-17: says so when a skipped file names no variable, and never prints a value', () => {
        const files = gatedFiles(REPORT, '/work', readSource);
        const secret = ['', 'home', 'alice', 'discs', 'red.iso'].join('/');
        const lines = skippedLines(files, () => `const x = '${secret}';\n`);
        expect(lines[0]).toBe(
            `gated tests all skipped: ${DISC_TEST} (2 skipped): names no variable it wanted`,
        );
        expect(lines.join('\n')).not.toContain(secret);
    });

    it('RELPAGE-17: the record holds the counts and the tree, and no path, file name or machine', () => {
        const record = recordOf(gatedFiles(REPORT, '/work', readSource), 'abc123');
        expect(record).toEqual({
            tree: 'abc123',
            games: { red: { passed: 0, skipped: 2 }, blue: { passed: 1, skipped: 1 } },
        });
        expect(JSON.stringify(record)).not.toMatch(/disc\.test|cart\.test|\/work/);
    });
});

/* a one-game repo released as 1.0.0, then a commit that changes the red game and has disc tests */
function releasedWithDiscTests() {
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/o/r.git');
    write('.gitignore', `${RECORD_FILE}\n`);
    commit('feat: the game', {
        'plugin/manifest.json': JSON.stringify({
            id: 'demo',
            name: 'Demo Station',
            version: '1.0.0',
            games: [{ id: 'red', title: 'The red Game', mapsSince: '1.0.0' }],
        }),
        'plugin/red/pack.ts': 'red',
        'package.json': JSON.stringify({ dependencies: { '@mabelguide/sdk': '^0.52.0' } }),
        LICENSE: 'the licence',
    });
    git('tag', 'v1.0.0');
    commit('feat(red): doors', {
        'plugin/red/pack.ts': 'x',
        [DISC_TEST]: `${SOURCE}describe.skipIf(!disc)('x', () => {});\n`,
        'release-notes/1.0.1.md': '# Red doors\n\n## The red Game\n\n- Doors are red.\n',
    });
}
const check = () =>
    spawnSync(process.execPath, [RELEASE_PAGE, 'check', '1.0.1', '--repo', repo], {
        env: outsideGit,
        encoding: 'utf8',
    });
const recordOn = (tree: string, passed: number, skipped = 0) =>
    write(RECORD_FILE, JSON.stringify({ tree, games: { red: { passed, skipped } } }));

describe("a release's gated tests", () => {
    it('RELPAGE-18: a game with disc tests and no record of them running is refused, by name', () => {
        releasedWithDiscTests();
        const r = check();
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('The red Game: no record of its disc or cartridge tests');
    });

    it('RELPAGE-18: a record whose tests all skipped, or from another tree, is refused, by name', () => {
        releasedWithDiscTests();
        const tree = workingTree(repo);
        recordOn(tree, 0);
        expect(check().stderr).toContain('The red Game: its disc or cartridge tests all skipped');
        recordOn('0'.repeat(40), 1);
        expect(check().stderr).toContain(
            'The red Game: its disc or cartridge tests last ran on another tree',
        );
    });

    it('RELPAGE-18: a record of tests that ran on this very tree lets the release through', () => {
        releasedWithDiscTests();
        recordOn(workingTree(repo), 1);
        const r = check();
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        expect(fs.readFileSync(path.join(repo, RECORD_FILE), 'utf8')).not.toMatch(
            /disc\.test|\/tmp/,
        );
    });

    it('RELPAGE-18: a game with no gated tests asks for no record, and a game with no heading neither', () => {
        releasedWithDiscTests();
        expect(
            gatedProblems({ repo, at: 'HEAD', games: [{ id: 'blue', title: 'The blue Game' }] }),
        ).toEqual([]);
        expect(gatedProblems({ repo, at: 'HEAD', games: [] })).toEqual([]);
    });
});

const SKIPIF_TEST = 'plugin/red/maps.test.ts';
/* a disc test that isn't named like one: the record must be asked for all the same */
function releasedWithPlainNamedDiscTests(notes = '') {
    releasedWithDiscTests();
    git('rm', '-q', DISC_TEST);
    commit('test(red): the disc test, renamed', {
        [SKIPIF_TEST]: `it.skipIf(!${ENV}.RED_DISC_PATH)('reads', () => {});\n`,
        'release-notes/1.0.1.md': `# Red doors\n\n## The red Game\n\n- Doors are red.\n${notes}`,
    });
}

describe('disc tests by what they do, and a partial run', () => {
    it('RELPAGE-19: a disc test with another name asks for its record too', () => {
        releasedWithPlainNamedDiscTests();
        const r = check();
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('The red Game: no record of its disc or cartridge tests');
    });

    it('RELPAGE-19: 1 passed and 59 skipped is refused, and the refusal names the command that makes a record', () => {
        releasedWithPlainNamedDiscTests();
        recordOn(workingTree(repo), 1, 58);
        const r = check();
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('The red Game: 58 of its disc or cartridge tests skipped');
        expect(r.stderr).toContain('node tools/gated-tests.mjs run --only-gated');
    });

    it('RELPAGE-19: a "Not run" line for the game lets skipped tests through, and stays off the page', () => {
        releasedWithPlainNamedDiscTests('\nNot run: red: the disc is on the other machine\n');
        recordOn(workingTree(repo), 1, 58);
        const r = check();
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        const page = spawnSync(process.execPath, [RELEASE_PAGE, 'page', '--repo', repo], {
            env: outsideGit,
            encoding: 'utf8',
        });
        expect(`${page.stdout}${page.stderr}`).not.toContain('the disc is on the other machine');
    });

    it('RELPAGE-19: "Not run" does not excuse a missing record', () => {
        releasedWithPlainNamedDiscTests('\nNot run: red: no disc here\n');
        expect(check().stderr).toContain('no record of its disc or cartridge tests');
    });
});

describe('the gated files alone', () => {
    it('RELPAGE-19: run --only-gated runs just the gated files and records the tree it ran on', () => {
        releasedWithPlainNamedDiscTests();
        write('plugin/red/plain.test.ts', 'it("x", () => {});\n');
        const seen: string[][] = [];
        const spawn = (_command: string, args: string[]) => {
            seen.push(args);
            const out = /--outputFile\.json=(.+)$/.exec(args.at(-1) ?? '')?.[1] ?? '';
            fs.writeFileSync(
                out,
                JSON.stringify({
                    testResults: [
                        {
                            name: path.join(repo, SKIPIF_TEST),
                            assertionResults: [{ status: 'passed' }, { status: 'pending' }],
                        },
                    ],
                }),
            );
            return { status: 0 };
        };
        expect(run(repo, { onlyGated: true, spawn })).toBe(0);
        expect(seen[0]).toContain(SKIPIF_TEST);
        expect(seen[0]).not.toContain('plugin/red/plain.test.ts');
        const record = JSON.parse(fs.readFileSync(path.join(repo, RECORD_FILE), 'utf8'));
        expect(record).toEqual({
            tree: workingTree(repo),
            games: { red: { passed: 1, skipped: 1 } },
        });
    });

    it('RELPAGE-19: a failing run writes no record and gives its exit status', () => {
        releasedWithPlainNamedDiscTests();
        expect(run(repo, { onlyGated: true, spawn: () => ({ status: 3 }) })).toBe(3);
        expect(fs.existsSync(path.join(repo, RECORD_FILE))).toBe(false);
    });
});
