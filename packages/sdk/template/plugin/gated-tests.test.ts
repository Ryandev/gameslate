import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    RECORD_FILE,
    gatedFiles,
    gatedProblems,
    gameLines,
    isGated,
    mergeRecords,
    run,
    runOptions,
    recordOf,
    skippedLines,
    wantedVariables,
    workingTree,
} from '../tools/gated-tests.mjs';

/*
 * The tests that need a disc or a cartridge, and what a release asks of them (RELPAGE-17 to 25,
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
            games: {
                red: { passed: 0, skipped: 2, failed: 0 },
                blue: { passed: 1, skipped: 1, failed: 0 },
            },
        });
        expect(JSON.stringify(record)).not.toMatch(/disc\.test|cart\.test|\/work/);
    });
});

/* a one-game repo released as 1.0.0, then a commit that changes the red game and has disc tests */
function releasedWithDiscTests() {
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/o/r.git');
    write('.gitignore', `${RECORD_FILE}\n.gated-tests.report.json\n`);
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

describe('in a commit hook', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("RELPAGE-19: reads the repo it is asked about, not the index git names for the hook's own", () => {
        releasedWithPlainNamedDiscTests();
        const tree = workingTree(repo);
        vi.stubEnv('GIT_INDEX_FILE', path.join(repo, 'another-index'));
        vi.stubEnv('GIT_DIR', path.join(repo, 'another-repo'));
        expect(workingTree(repo)).toBe(tree);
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
            fs.writeFileSync(path.join(path.dirname(out), 'errors.txt'), '0');
            return { status: 0 };
        };
        expect(run(repo, { onlyGated: true, spawn })).toBe(0);
        expect(seen[0]).toContain(SKIPIF_TEST);
        expect(seen[0]).not.toContain('plugin/red/plain.test.ts');
        const record = JSON.parse(fs.readFileSync(path.join(repo, RECORD_FILE), 'utf8'));
        expect(record).toEqual({
            tree: workingTree(repo),
            games: { red: { passed: 1, skipped: 1, failed: 0 } },
        });
    });

    it('RELPAGE-20: a run that left no report records nothing and gives its exit status', () => {
        releasedWithPlainNamedDiscTests();
        expect(run(repo, { onlyGated: true, spawn: () => ({ status: 3 }) })).toBe(3);
        expect(fs.existsSync(path.join(repo, RECORD_FILE))).toBe(false);
    });
});

const BLUE_TEST = 'plugin/blue/x.test.ts';
/* the released repo with a second game that has a disc test, both games in the notes */
function releasedWithTwoGames(notes = '') {
    git('init', '-q');
    git('remote', 'add', 'origin', 'https://github.com/o/r.git');
    write('.gitignore', `${RECORD_FILE}\n.gated-tests.report.json\n`);
    const games = [
        { id: 'red', title: 'The red Game', mapsSince: '1.0.0' },
        { id: 'blue', title: 'The blue Game', mapsSince: '1.0.0' },
    ];
    const gated = `${SOURCE}describe.skipIf(!disc)('x', () => {});\n`;
    commit('feat: the games', {
        'plugin/manifest.json': JSON.stringify({
            id: 'demo',
            name: 'Demo Station',
            version: '1.0.0',
            games,
        }),
        'plugin/red/pack.ts': 'red',
        'plugin/blue/pack.ts': 'blue',
        [DISC_TEST]: gated,
        [BLUE_TEST]: gated,
        'package.json': JSON.stringify({ dependencies: { '@mabelguide/sdk': '^0.52.0' } }),
        LICENSE: 'the licence',
    });
    git('tag', 'v1.0.0');
    commit('feat(red,blue): doors', {
        'plugin/red/pack.ts': 'x',
        'plugin/blue/pack.ts': 'x',
        'release-notes/1.0.1.md': `# Doors\n\n## The red Game\n\n- Doors are red.\n\n## The blue Game\n\n- Doors are blue.\n${notes}`,
    });
}
interface FileResult {
    file: string;
    /** each test's result */
    tests: string[];
    status?: string;
}
/* what `gated-tests.mjs report` prints in the repo: a program of its own, as the check runs it */
function reportLines() {
    const tool = path.join(path.dirname(RELEASE_PAGE), 'gated-tests.mjs');
    write('tools/gated-tests.mjs', fs.readFileSync(tool, 'utf8'));
    const copy = path.join(repo, 'tools/gated-tests.mjs');
    const r = spawnSync(process.execPath, [copy, 'report'], { env: outsideGit, encoding: 'utf8' });
    expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: '' });
    return r.stdout.trim().split('\n');
}
/* stands in for `yarn vitest run`: writes the report vitest would, and says what it was asked */
function fakeVitest(results: FileResult[], status: number | null = 0, during = () => {}) {
    const seen: string[][] = [];
    const spawn = (_command: string, args: string[]) => {
        seen.push(args);
        during();
        const out = /--outputFile\.json=(.+)$/.exec(args.at(-1) ?? '')?.[1] ?? '';
        const testResults = results.map(r => ({
            name: path.join(repo, r.file),
            status: r.status ?? (r.tests.includes('failed') ? 'failed' : 'passed'),
            assertionResults: r.tests.map(t => ({ status: t })),
        }));
        fs.writeFileSync(out, JSON.stringify({ testResults }));
        fs.writeFileSync(path.join(path.dirname(out), 'errors.txt'), '0');
        return { status };
    };
    return { seen, spawn };
}
const readGames = () => {
    const { games }: { games: Record<string, object> } = JSON.parse(
        fs.readFileSync(path.join(repo, RECORD_FILE), 'utf8'),
    );
    return games;
};
const PASSED = { passed: 2, skipped: 0, failed: 0 };
const redPasses = { file: DISC_TEST, tests: ['passed', 'passed'] };
const bluePasses = { file: BLUE_TEST, tests: ['passed', 'passed'] };
const blueFails = { file: BLUE_TEST, tests: ['passed', 'failed'] };
let said: string[] = [];
let warned: string[] = [];
beforeEach(() => {
    said = [];
    warned = [];
    vi.spyOn(console, 'error').mockImplementation((line: string) => void warned.push(line));
    vi.spyOn(console, 'log').mockImplementation((line: string) => void said.push(line));
});
afterEach(() => vi.restoreAllMocks());

describe('a record for each game', () => {
    it("RELPAGE-20: one game's failure leaves the other's record, and the failed one is refused, a Not run line or not", () => {
        releasedWithTwoGames('\nNot run: blue: its disc is elsewhere\n');
        const { spawn } = fakeVitest([redPasses, blueFails], 1);
        expect(run(repo, { onlyGated: true, spawn })).toBe(1);
        expect(readGames()).toEqual({ red: PASSED, blue: { passed: 0, skipped: 0, failed: 1 } });
        const r = check();
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('The blue Game: 1 of its disc or cartridge tests failed');
        expect(r.stderr).not.toContain('The red Game');
    });

    it('RELPAGE-20: a file that could not be loaded, or that never ran, is a failure', () => {
        releasedWithTwoGames();
        const broken = fakeVitest([{ file: BLUE_TEST, tests: [], status: 'failed' }], 1);
        run(repo, { onlyGated: true, spawn: broken.spawn });
        expect(readGames()).toEqual({
            red: { passed: 0, skipped: 0, failed: 1 },
            blue: { passed: 0, skipped: 0, failed: 1 },
        });
    });

    it('RELPAGE-20: a run that failed with no file to blame records nothing', () => {
        releasedWithTwoGames();
        const { spawn } = fakeVitest([redPasses, bluePasses], 1);
        expect(run(repo, { onlyGated: true, spawn })).toBe(1);
        expect(fs.existsSync(path.join(repo, RECORD_FILE))).toBe(false);
    });

    it('RELPAGE-20: a gated file a passing run never ran is a failure, named, and the run exits with one', () => {
        releasedWithTwoGames();
        for (const onlyGated of [true, false]) {
            expect(run(repo, { onlyGated, spawn: fakeVitest([redPasses]).spawn })).toBe(1);
            expect(readGames()).toEqual({
                red: PASSED,
                blue: { passed: 0, skipped: 0, failed: 1 },
            });
            expect(warned).toContain(`gated tests never ran: ${BLUE_TEST}`);
            warned = [];
        }
    });

    it('RELPAGE-20: an error outside every test records nothing, another file failing or not (the real vitest)', () => {
        releasedWithTwoGames();
        /* vitest keeps its own cache there */
        write('.gitignore', `node_modules\n${RECORD_FILE}\n.gated-tests.report.json\n`);
        /* by its own place, for a plugin's repo on the gaming PC and in CI has no node_modules (Yarn's PnP) */
        const { resolve } = createRequire(import.meta.url);
        const installed = path.dirname(resolve('vitest/package.json'));
        const api = pathToFileURL(path.join(installed, 'dist/index.js')).href;
        const file = (body: string) =>
            `import { expect, it } from '${api}';\nit.skipIf(false)('a', async () => {${body}});\n`;
        const late = file(
            "setTimeout(() => { throw new Error('late'); }, 5); await new Promise(r => setTimeout(r, 50));",
        );
        const [passes, fails] = [file('expect(1).toBe(1);'), file('expect(1).toBe(2);')];
        const vitest = path.join(installed, 'vitest.mjs');
        const env = Object.fromEntries(
            Object.entries(outsideGit).filter(([k]) => !k.startsWith('VITEST')),
        );
        const spawn = (_command: string, [, ...args]: string[]) =>
            spawnSync(process.execPath, [vitest, ...args], { cwd: repo, env, stdio: 'pipe' });
        const runWith = (red: string, blue: string) => {
            write(DISC_TEST, red);
            write(BLUE_TEST, blue);
            warned = [];
            return run(repo, { onlyGated: true, spawn });
        };
        /* the report is this vitest's own, so a plain failure is told as one */
        expect(runWith(passes, fails)).toBe(1);
        expect(readGames()).toEqual({
            red: { passed: 1, skipped: 0, failed: 0 },
            blue: { passed: 0, skipped: 0, failed: 1 },
        });
        for (const blue of [fails, passes]) {
            fs.rmSync(path.join(repo, RECORD_FILE), { force: true });
            expect(runWith(late, blue)).toBe(1);
            expect(fs.existsSync(path.join(repo, RECORD_FILE))).toBe(false);
            expect(warned.join('\n')).toContain('nothing recorded: an error outside every test');
        }
    }, 120_000);
});

describe('the games a release changes, alone', () => {
    it("RELPAGE-21: --games runs those games' files and adds them to the same tree's record", () => {
        releasedWithTwoGames();
        const red = fakeVitest([redPasses]);
        run(repo, { onlyGated: true, games: ['red'], spawn: red.spawn });
        expect(red.seen[0]).toContain(DISC_TEST);
        expect(red.seen[0]).not.toContain(BLUE_TEST);
        expect(readGames()).toEqual({ red: PASSED });
        const one = check();
        expect(one.status).toBe(1);
        expect(one.stderr).toContain('The blue Game: no record of its disc or cartridge tests');
        expect(one.stderr).toContain('run --only-gated --games blue');
        expect(one.stderr).not.toContain('The red Game');

        const blue = fakeVitest([bluePasses]);
        run(repo, { onlyGated: true, games: ['blue'], spawn: blue.spawn });
        expect(readGames()).toEqual({ red: PASSED, blue: PASSED });
        expect(check().status).toBe(0);
    });

    it('RELPAGE-21: a "Not run" line does not stand in for a game the record lacks', () => {
        releasedWithTwoGames('\nNot run: blue: no disc here\n');
        run(repo, { onlyGated: true, games: ['red'], spawn: fakeVitest([redPasses]).spawn });
        expect(check().stderr).toContain('The blue Game: no record of its disc');
    });

    it('RELPAGE-21: the record of another tree is dropped whole', () => {
        releasedWithTwoGames();
        run(repo, { onlyGated: true, games: ['red'], spawn: fakeVitest([redPasses]).spawn });
        write('plugin/blue/pack.ts', 'y');
        run(repo, { onlyGated: true, games: ['blue'], spawn: fakeVitest([bluePasses]).spawn });
        expect(readGames()).toEqual({ blue: PASSED });
    });

    it('RELPAGE-21: a file changed while the tests ran leaves nothing recorded, says so and fails', () => {
        releasedWithTwoGames();
        const edits = fakeVitest([redPasses, bluePasses], 0, () =>
            write('plugin/blue/pack.ts', 'z'),
        );
        expect(run(repo, { onlyGated: true, spawn: edits.spawn })).toBe(1);
        expect(fs.existsSync(path.join(repo, RECORD_FILE))).toBe(false);
        expect(warned.join('\n')).toContain('files changed while the tests ran');
        /* the notes are no part of the tree */
        const notes = fakeVitest([redPasses, bluePasses], 0, () =>
            write('release-notes/1.0.1.md', 'x'),
        );
        expect(run(repo, { onlyGated: true, spawn: notes.spawn })).toBe(0);
        expect(readGames()).toEqual({ red: PASSED, blue: PASSED });
    });

    it("RELPAGE-21: a file changed during a plain check leaves the tests' own exit status, and nothing recorded", () => {
        releasedWithTwoGames();
        const good = [redPasses, bluePasses];
        const runWith = (status: number | null) => {
            warned = [];
            const edits = fakeVitest(good, status, () =>
                write('README.md', `${said.length}${status}x`),
            );
            return run(repo, { spawn: edits.spawn });
        };
        expect(runWith(0)).toBe(0);
        expect(warned).toEqual([
            'gated tests: nothing recorded: files changed while the tests ran, so they vouch for no tree',
        ]);
        expect(fs.existsSync(path.join(repo, RECORD_FILE))).toBe(false);
        /* a run a signal ended has no status, and one with no file to blame is broken whatever changed */
        expect(runWith(null)).toBe(1);
        expect(runWith(3)).toBe(3);
        const fails = fakeVitest([redPasses, blueFails], 1, () => write('README.md', 'y'));
        expect(run(repo, { spawn: fails.spawn })).toBe(1);
    });

    it('RELPAGE-21: the report never passes off an older run, a broken file or none as this one', () => {
        releasedWithTwoGames();
        const skips = { file: BLUE_TEST, tests: ['skipped'] };
        const none = /^gated tests: no run vouches for the files as they are now.*isn't known$/;
        /* none yet, then one of the form before, then one cut short */
        for (const old of [undefined, '[]', '{"tree": "ab', 'null']) {
            if (old !== undefined) write('.gated-tests.report.json', old);
            expect(reportLines()).toEqual([expect.stringMatching(none)]);
        }
        run(repo, { spawn: fakeVitest([redPasses, skips]).spawn });
        expect(reportLines()).toHaveLength(3);
        /* a file changes during the next check */
        const edits = fakeVitest([redPasses, skips], 0, () => write('README.md', 'x'));
        expect(run(repo, { spawn: edits.spawn })).toBe(0);
        expect(reportLines()).toEqual([expect.stringMatching(none)]);
        /* and is put back: the record is of these files, the lost report isn't made up */
        fs.rmSync(path.join(repo, 'README.md'));
        expect(reportLines()).toEqual([
            expect.stringContaining('; an earlier run on them says:'),
            'gated tests of blue: 0 passed, 1 skipped, 0 failed',
            'gated tests of red: 2 passed, 0 skipped, 0 failed',
        ]);
        /* changed after the tests, before the report */
        run(repo, { spawn: fakeVitest([redPasses, skips]).spawn });
        write('README.md', 'z');
        expect(reportLines()).toEqual([expect.stringMatching(none)]);
    });

    it('RELPAGE-21: a game with no gated tests is refused before anything runs, and so is a flag that makes no sense', () => {
        releasedWithTwoGames();
        const { seen, spawn } = fakeVitest([]);
        expect(() => run(repo, { onlyGated: true, games: ['red', 'green'], spawn })).toThrow(
            'no gated tests of green; the games with some: blue, red',
        );
        expect(seen).toEqual([]);
        expect(runOptions([])).toEqual({});
        expect(runOptions(['--only-gated'])).toEqual({ onlyGated: true });
        expect(runOptions(['--only-gated', '--games', 'red,blue'])).toEqual({
            onlyGated: true,
            games: ['red', 'blue'],
        });
        for (const wrong of [
            ['--games', 'red'],
            ['--only-gated', '--games'],
            ['--only-gated', '--games', ','],
            ['--only-gated', 'red'],
            ['--only-gated', '--games', 'red', 'blue'],
        ])
            expect(runOptions(wrong), wrong.join(' ')).toBeUndefined();
    });

    it('RELPAGE-21: a repo with no gated tests runs none of its others under --only-gated', () => {
        git('init', '-q');
        commit('feat: x', { 'plugin/red/plain.test.ts': 'it("x", () => {});\n' });
        const { seen, spawn } = fakeVitest([]);
        expect(run(repo, { onlyGated: true, spawn })).toBe(0);
        expect(seen).toEqual([]);
    });
});

describe('a plain check after a good run', () => {
    it('RELPAGE-22: skips leave the pass of the same tree as it was, and the release goes through', () => {
        releasedWithTwoGames();
        run(repo, { onlyGated: true, spawn: fakeVitest([redPasses, bluePasses]).spawn });
        const skips = [DISC_TEST, BLUE_TEST].map(file => ({ file, tests: ['skipped', 'passed'] }));
        run(repo, { spawn: fakeVitest(skips).spawn });
        expect(readGames()).toEqual({ red: PASSED, blue: PASSED });
        expect(check().status).toBe(0);
        /* on another tree the pass says nothing any more */
        write('plugin/red/pack.ts', 'y');
        run(repo, { spawn: fakeVitest(skips).spawn });
        expect(readGames()).toMatchObject({ red: { passed: 1, skipped: 1 } });
    });

    const all = { passed: 3, skipped: 0, failed: 0 };
    const some = { passed: 1, skipped: 2, failed: 0 };
    const failed = { passed: 0, skipped: 0, failed: 1 };
    /* a failed beforeAll: its two tests are skipped, and the file failed */
    const failedHook = { passed: 0, skipped: 2, failed: 1 };
    const skips = { passed: 0, skipped: 2, failed: 0 };
    it.each([
        ['fewer skips replace more', some, all, all],
        ['more skips leave fewer', all, some, all],
        ['a failure replaces a pass', all, failed, failed],
        ['skips leave a failure', failed, some, failed],
        ['as many skips as the failed run had leave its failure', failedHook, skips, failedHook],
        ['a pass with none skipped replaces a failure', failedHook, all, all],
        /* the old form, with no count of failures */
        [
            'an old record’s pass is kept',
            { passed: 3, skipped: 0 },
            some,
            { passed: 3, skipped: 0 },
        ],
    ])('RELPAGE-22: %s', (_, was, now, kept) => {
        const merged = mergeRecords(
            { tree: 't', games: { red: was } },
            { tree: 't', games: { red: now } },
        );
        expect(merged).toEqual({ tree: 't', games: { red: kept } });
    });

    it('RELPAGE-22: a failure stays through a run that skips, so a "Not run" line cannot let it out', () => {
        releasedWithTwoGames('\nNot run: blue: no disc here\n');
        const hook = { file: BLUE_TEST, tests: ['skipped', 'skipped'], status: 'failed' };
        run(repo, { onlyGated: true, spawn: fakeVitest([redPasses, hook], 1).spawn });
        const skips = { file: BLUE_TEST, tests: ['skipped', 'skipped'] };
        for (const onlyGated of [false, true])
            run(repo, { onlyGated, spawn: fakeVitest([redPasses, skips]).spawn });
        expect(check().stderr).toContain('The blue Game: 1 of its disc or cartridge tests failed');
    });

    it('RELPAGE-22: a failure another run records meanwhile is not written over by the old pass', () => {
        releasedWithTwoGames();
        run(repo, { onlyGated: true, spawn: fakeVitest([redPasses, bluePasses]).spawn });
        const skips = [DISC_TEST, BLUE_TEST].map(file => ({ file, tests: ['skipped', 'skipped'] }));
        const other = () =>
            run(repo, { onlyGated: true, spawn: fakeVitest([redPasses, blueFails], 1).spawn });
        run(repo, { spawn: fakeVitest(skips, 0, other).spawn });
        expect(readGames()).toMatchObject({ red: PASSED, blue: { passed: 0, failed: 1 } });
    });

    it('RELPAGE-22: the line of a kept failure names the way out, and a kept pass needs none', () => {
        releasedWithTwoGames();
        run(repo, { onlyGated: true, spawn: fakeVitest([redPasses, blueFails], 1).spawn });
        const skips = [DISC_TEST, BLUE_TEST].map(file => ({ file, tests: ['skipped', 'passed'] }));
        run(repo, { onlyGated: true, spawn: fakeVitest(skips).spawn });
        const [blue, red] = said.slice(-2);
        expect(blue).toContain(
            `supply the files they want, or delete ${RECORD_FILE} (every game's record) and run again`,
        );
        expect(red).not.toContain('delete');
        /* and it is one */
        fs.rmSync(path.join(repo, RECORD_FILE));
        run(repo, { onlyGated: true, spawn: fakeVitest(skips).spawn });
        expect(readGames()).toMatchObject({ blue: { failed: 0 } });
    });

    it('RELPAGE-22: a record that cannot be read is named before the tests start, counts as none, and is written whole', () => {
        releasedWithTwoGames();
        for (const half of ['{"tree": "ab', '{"tree": "ab"}', 'null']) {
            write(RECORD_FILE, half);
            expect(check().stderr).toContain('The red Game: no record of its disc');
            warned = [];
            let before: string[] = [];
            const { spawn } = fakeVitest([redPasses, bluePasses], 0, () => {
                before = [...warned];
            });
            expect(run(repo, { onlyGated: true, spawn })).toBe(0);
            expect(before).toEqual([`${RECORD_FILE} can't be read, so it counts as no record`]);
            expect(readGames()).toEqual({ red: PASSED, blue: PASSED });
        }
        expect(check().status).toBe(0);
        /* what a killed run leaves is no part of the tree, and the next run clears it */
        const tree = workingTree(repo);
        write(`${RECORD_FILE}.half`, '{"tree": "ab');
        expect(workingTree(repo)).toBe(tree);
        run(repo, { onlyGated: true, spawn: fakeVitest([redPasses, bluePasses]).spawn });
        expect(fs.readdirSync(repo).filter(f => f.endsWith('.half'))).toEqual([]);
    });

    it('RELPAGE-22: a run stopped while it writes leaves the old record', () => {
        releasedWithTwoGames();
        const { spawn } = fakeVitest([redPasses, bluePasses]);
        run(repo, { onlyGated: true, spawn });
        const old = fs.readFileSync(path.join(repo, RECORD_FILE), 'utf8');
        vi.spyOn(fs, 'renameSync').mockImplementation(() => {
            throw new Error('stopped');
        });
        expect(() =>
            run(repo, { onlyGated: true, spawn: fakeVitest([redPasses, blueFails], 1).spawn }),
        ).toThrow('stopped');
        expect(fs.readFileSync(path.join(repo, RECORD_FILE), 'utf8')).toBe(old);
    });
});

describe('what it says, and the notes', () => {
    it('RELPAGE-23: a setting read with findLocalEnv is named as the others are', () => {
        /* put together here, as ENV is */
        const read = (fn: string, name: string) => `const x = ${fn}Env('${name}', 'why');\n`;
        const source = read('findLocal', 'RED_SAVES') + read('requireLocal', 'RED_RUN');
        expect(wantedVariables(source)).toEqual(['RED_RUN', 'RED_SAVES']);
    });

    it('RELPAGE-24: the gated run ends with one line for each game in the record', () => {
        releasedWithTwoGames();
        run(repo, { onlyGated: true, games: ['red'], spawn: fakeVitest([redPasses]).spawn });
        run(repo, { onlyGated: true, games: ['blue'], spawn: fakeVitest([blueFails], 1).spawn });
        expect(said.slice(-2)).toEqual([
            'gated tests of blue: 0 passed, 0 skipped, 1 failed',
            'gated tests of red: 2 passed, 0 skipped, 0 failed',
        ]);
        const redSkips = fakeVitest([{ file: DISC_TEST, tests: ['skipped'] }]);
        run(repo, { onlyGated: true, games: ['red'], spawn: redSkips.spawn });
        expect(said.slice(-2)).toEqual([
            'gated tests of blue: 0 passed, 0 skipped, 1 failed',
            'gated tests of red: 2 passed, 0 skipped, 0 failed (from an earlier run on this tree: this one skipped 1)',
        ]);
        expect(gameLines({ tree: 't', games: { red: { passed: 1, skipped: 2 } } })).toEqual([
            'gated tests of red: 1 passed, 2 skipped, 0 failed',
        ]);
    });

    it('RELPAGE-24: the report that ends the check names each game too', () => {
        releasedWithTwoGames();
        /* the tool is part of the tree, so it is there before the run */
        reportLines();
        run(repo, {
            spawn: fakeVitest([redPasses, { file: BLUE_TEST, tests: ['skipped'] }]).spawn,
        });
        expect(said).toEqual([]);
        expect(reportLines()).toEqual([
            `gated tests all skipped: ${BLUE_TEST} (1 skipped): wanted RED_DISC_PATH, RED_ROM_PATH`,
            'gated tests of blue: 0 passed, 1 skipped, 0 failed',
            'gated tests of red: 2 passed, 0 skipped, 0 failed',
        ]);
    });

    it('RELPAGE-25: a "Not run" line committed after the run leaves its record good, and any other change does not', () => {
        releasedWithTwoGames();
        const skipsOne = { file: BLUE_TEST, tests: ['passed', 'skipped'] };
        run(repo, { onlyGated: true, spawn: fakeVitest([redPasses, skipsOne]).spawn });
        expect(check().stderr).toContain('The blue Game: 1 of its disc or cartridge tests skipped');
        const notes = fs.readFileSync(path.join(repo, 'release-notes/1.0.1.md'), 'utf8');
        commit('docs: what was not run', {
            'release-notes/1.0.1.md': `${notes}\nNot run: blue: its save is elsewhere\n`,
        });
        const r = check();
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        /* only the folder at the root: one of the name elsewhere counts */
        commit('fix(red): doors', { 'plugin/red/release-notes/x.md': 'x' });
        expect(check().stderr).toContain(
            'The red Game: its disc or cartridge tests last ran on another tree',
        );
    });

    it('RELPAGE-25: a gated file that names release-notes is refused, by the run and by the check of a release', () => {
        releasedWithTwoGames();
        /* an ordinary test may: no record speaks for it */
        commit('test(red): the notes', {
            'plugin/red/plain.test.ts': 'it("release-notes", () => {});\n',
        });
        run(repo, { onlyGated: true, spawn: fakeVitest([redPasses, bluePasses]).spawn });
        expect(check().status).toBe(0);
        commit('test(red): a disc test that reads the notes', {
            [DISC_TEST]: `${SOURCE}it.skipIf(!disc)('reads release-notes/', () => {});\n`,
        });
        const refusal = `may not read release-notes/, which its record leaves out (RELPAGE-25): ${DISC_TEST}`;
        const { seen, spawn } = fakeVitest([redPasses, bluePasses]);
        expect(() => run(repo, { onlyGated: true, spawn })).toThrow(refusal);
        expect(() => run(repo, { spawn })).toThrow(refusal);
        expect(seen).toEqual([]);
        expect(check().stderr).toContain(refusal);
    });
});
