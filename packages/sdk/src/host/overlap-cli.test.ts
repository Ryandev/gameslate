import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { blankProblem, pdfProblem, SAME_ORDER_MISSED } from './overlap-report.js';
import { insertGameSupportBlock } from '../game-support/support-render.js';
import { SAMPLE_BODY } from '../game-support/testing/sample-game.js';
import { sampleFile } from '../game-support/testing/sample-file.js';
import { folderOf, sampleMaps, samplePlugin } from './testing/sample-plugin.js';

/* The bin imports the built lib/ (git-ignored, made by the sdk's prepack): build it as prepack does. */
const sdkDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const bin = path.join(sdkDir, 'bin', 'mabel-plugin.mjs');
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');

let tmp = '';

beforeAll(() => {
    const built = spawnSync(process.execPath, [tsc, '-p', 'tsconfig.publish.json'], {
        cwd: sdkDir,
        encoding: 'utf8',
    });
    expect(built.stdout + built.stderr).toBe('');
    expect(built.status).toBe(0);
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-overlap-'));
    fs.mkdirSync(path.join(tmp, 'sources'));
    fs.writeFileSync(
        path.join(tmp, 'sources', 'wiki-a.txt'),
        'Long ago, a dark wizard stole the golden relic from the sleeping kingdom.',
    );
    fs.writeFileSync(
        path.join(tmp, 'guide.md'),
        "Intro line.\nA wizard of darkness stole the sleeping kingdom's golden relic, long ago.\n",
    );
}, 120_000);

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/* Room for a loaded check, where spawnSync under vitest's 5 s default timed out (#248). A
 * synchronous test is timed too; this is not a budget, the CLI has none. */
const SPAWN_TEST_TIMEOUT_MS = 60_000;

describe('mabel-plugin overlap --paraphrase', () => {
    const run = (...args: string[]) =>
        spawnSync(process.execPath, [bin, 'overlap', ...args], { encoding: 'utf8' });

    it(
        'OVERLAP-03, OVERLAP-19: prints the sentence, its source sentence, the shared words and the count, says which file it is on and that it is done, and exits 0',
        () => {
            const guide = path.join(tmp, 'guide.md');
            const r = run(path.join(tmp, 'sources'), guide, '--paraphrase');
            expect(r.stderr).toBe(`overlap: comparing ${guide} (1 of 1)\n`);
            expect(r.stdout.split('\n')).toEqual([
                `${guide}:2: "A wizard of darkness stole the sleeping kingdom's golden relic, long ago."`,
                '    follows wiki-a.txt: "Long ago, a dark wizard stole the golden relic from the sleeping kingdom."',
                '    shared 8 (89%): ago golden kingdom long relic sleep stole wizard',
                '1 sentence(s) to read, from 1 text(s) compared against 1 source file(s): done',
                `note: ${SAME_ORDER_MISSED}`,
                '',
            ]);
            expect(r.status).toBe(0);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );

    it(
        'OVERLAP-03: the default mode still fails on a shared run, so only --paraphrase is no gate',
        () => {
            const same = path.join(tmp, 'same.md');
            fs.writeFileSync(same, 'a dark wizard stole the golden relic');
            expect(run(path.join(tmp, 'sources'), same).status).toBe(1);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );
});

describe('mabel-plugin overlap: the default mode says what it misses', () => {
    it(
        'OVERLAP-20: ends with the note that a retelling in the source order passes',
        () => {
            const clean = path.join(tmp, 'clean20.md');
            fs.writeFileSync(clean, 'nothing in common with anything at all here');
            const done = spawnSync(
                process.execPath,
                [bin, 'overlap', path.join(tmp, 'sources'), clean],
                {
                    encoding: 'utf8',
                },
            );
            expect(done.stdout.split('\n')).toContain(`note: ${SAME_ORDER_MISSED}`);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );
});

describe('mabel-plugin overlap with a PDF', () => {
    const run = (...args: string[]) =>
        spawnSync(process.execPath, [bin, 'overlap', ...args], { encoding: 'utf8' });

    it(
        'OVERLAP-18: a PDF to check is refused by name, exit 2, nothing printed',
        () => {
            const pdf = path.join(tmp, 'ff7-guide.pdf');
            fs.writeFileSync(pdf, '%PDF-1.7 not text');
            const done = run(path.join(tmp, 'sources'), path.join(tmp, 'guide.md'), pdf);
            expect(done.stderr).toBe(pdfProblem(pdf) + '\n');
            expect(done.stdout).toBe('');
            expect(done.status).toBe(2);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );

    it(
        'OVERLAP-18: a PDF among the sources is refused too, whatever it is called, and every one is named',
        () => {
            const dir = path.join(tmp, 'pdf-sources');
            fs.mkdirSync(dir);
            fs.writeFileSync(path.join(dir, 'wiki-a.txt'), 'Plain words of a source here.');
            fs.writeFileSync(path.join(dir, 'scan.pdf'), 'x');
            fs.writeFileSync(path.join(dir, 'disguised.txt'), '%PDF-1.4\n');
            const done = run(dir, path.join(tmp, 'guide.md'), '--paraphrase');
            expect(done.stderr.split('\n').sort()).toEqual(
                [
                    pdfProblem(path.join(dir, 'disguised.txt')),
                    pdfProblem(path.join(dir, 'scan.pdf')),
                    '',
                ].sort(),
            );
            expect(done.stdout).toBe('');
            expect(done.status).toBe(2);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );
});

describe('mabel-plugin overlap with a text that has no words', () => {
    const run = (...args: string[]) =>
        spawnSync(process.execPath, [bin, 'overlap', ...args], { encoding: 'utf8' });

    it(
        'OVERLAP-21: a blank file to check is refused by name, exit 2, in both modes, nothing printed',
        () => {
            const blank = path.join(tmp, 'blank-guide.txt');
            fs.writeFileSync(blank, '\f\n\f\n\f\n');
            for (const mode of [[], ['--paraphrase'], ['--order']]) {
                const done = run(path.join(tmp, 'sources'), blank, ...mode);
                expect(done.stderr).toBe(blankProblem(blank) + '\n');
                expect(done.stdout).toBe('');
                expect(done.status).toBe(2);
            }
        },
        SPAWN_TEST_TIMEOUT_MS * 3,
    );

    it(
        'OVERLAP-21: a blank source is named with a PDF source, and counts towards nothing',
        () => {
            const dir = path.join(tmp, 'blank-sources');
            fs.mkdirSync(dir);
            fs.writeFileSync(path.join(dir, 'wiki-a.txt'), 'Plain words of a source here.');
            fs.writeFileSync(path.join(dir, 'wiki-b.txt'), '\f\f\n');
            fs.writeFileSync(path.join(dir, 'scan.pdf'), 'x');
            const done = run(dir, path.join(tmp, 'guide.md'));
            expect(done.stderr.split('\n').sort()).toEqual(
                [
                    blankProblem(path.join(dir, 'wiki-b.txt')),
                    pdfProblem(path.join(dir, 'scan.pdf')),
                    '',
                ].sort(),
            );
            expect(done.stdout).toBe('');
            expect(done.status).toBe(2);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );
});

describe('mabel-plugin overlap with files it cannot read', () => {
    const run = (...args: string[]) =>
        spawnSync(process.execPath, [bin, 'overlap', ...args], { encoding: 'utf8' });

    it(
        'OVERLAP-12: a missing file is one line naming it, exit 2, no stack trace, and no file is read',
        () => {
            const missing = path.join(tmp, 'deleted.md');
            const r = run(path.join(tmp, 'sources'), path.join(tmp, 'guide.md'), missing);
            expect(r.stderr).toBe('overlap: no such file: ' + missing + '\n');
            expect(r.stderr).not.toMatch(/^\s+at /m);
            expect(r.stdout).toBe('');
            expect(r.status).toBe(2);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );

    it(
        'OVERLAP-12: every missing file is named, one line each, in the order given',
        () => {
            const a = path.join(tmp, 'gone-a.md');
            const b = path.join(tmp, 'gone-b.md');
            const guide = path.join(tmp, 'guide.md');
            const r = run(path.join(tmp, 'sources'), a, guide, b, '--paraphrase');
            expect(r.stderr.split('\n')).toEqual([
                'overlap: no such file: ' + a,
                'overlap: no such file: ' + b,
                '',
            ]);
            expect(r.stdout).toBe('');
            expect(r.status).toBe(2);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );

    it(
        'OVERLAP-12: a directory given as a file is one line too, exit 2',
        () => {
            const r = run(path.join(tmp, 'sources'), path.join(tmp, 'guide.md'), tmp);
            expect(r.stderr).toBe('overlap: not a readable file: ' + tmp + '\n');
            expect(r.stdout).toBe('');
            expect(r.status).toBe(2);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );

    it(
        'OVERLAP-12: present files alone still exit 1 on a shared run and 0 on none',
        () => {
            const same = path.join(tmp, 'same12.md');
            fs.writeFileSync(same, 'a dark wizard stole the golden relic');
            expect(run(path.join(tmp, 'sources'), same).status).toBe(1);
            const clean = path.join(tmp, 'clean12.md');
            fs.writeFileSync(clean, 'nothing in common with anything at all here');
            expect(run(path.join(tmp, 'sources'), clean, '--paraphrase').status).toBe(0);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );
});

describe('mabel-plugin overlap --order', () => {
    const run = (...args: string[]) =>
        spawnSync(process.execPath, [bin, 'overlap', ...args], { encoding: 'utf8' });

    it(
        'OVERLAP-15, OVERLAP-17: lists a retelling in the source order, says what it misses, and exits 0',
        () => {
            const dir = path.join(tmp, 'order-sources');
            fs.mkdirSync(dir);
            fs.writeFileSync(
                path.join(dir, 'site-a.txt'),
                'Garrick the troll guards the bridge. First he swings his club overhead, then he stomps the planks, and finally he roars loudly before charging forward.',
            );
            const guide = path.join(tmp, 'order.md');
            fs.writeFileSync(
                guide,
                'Intro.\n\nInitially the troll swings his cudgel overhead, afterwards he stamps the planks, lastly he roars loudly then charges forward.\n',
            );
            const r = run(dir, guide, '--order');
            expect(r.stderr).toBe('');
            expect(r.stdout).toContain(guide + ':3: ');
            expect(r.stdout).toContain('follows site-a.txt:');
            expect(r.stdout).toContain('1 passage(s) to read in order against 1 source file(s)');
            expect(r.stdout).toMatch(/misses .*synonyms/);
            expect(r.status).toBe(0);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );

    it(
        'OVERLAP-16: warns on a source with few whole sentences',
        () => {
            const dir = path.join(tmp, 'order-scan');
            fs.mkdirSync(dir);
            fs.writeFileSync(
                path.join(dir, 'scan.txt'),
                Array.from({ length: 200 }, (_, i) => 'word' + i).join(' '),
            );
            const r = run(dir, path.join(tmp, 'guide.md'), '--order');
            expect(r.stdout).toContain('warning: scan.txt has very few whole sentences');
            expect(r.status).toBe(0);
        },
        SPAWN_TEST_TIMEOUT_MS,
    );
});

/* here for the built lib/: a second build of it in a file of its own would race this one */
describe('mabel-plugin support and open-list --maps', () => {
    it(
        'SUPPORT-51, SUPPORT-52: both end on 1 when a mark is higher than the built maps show, and say which were not checked',
        () => {
            const base = sampleFile();
            const logo = { state: 'yes', seen: 'a run' };
            const record = { ...base, features: { ...base.features, 'look.logo': logo } };
            const games = folderOf({
                'sample-game/support.json': record,
                'sample-game/README.md': insertGameSupportBlock(SAMPLE_BODY, base),
            });
            const [plugin, none, all] = [samplePlugin(), sampleMaps([]), sampleMaps(['logo'])];
            const run = (command: string, ...more: string[]) =>
                spawnSync(process.execPath, [bin, command, games, '--built', plugin, ...more], {
                    encoding: 'utf8',
                });
            try {
                const high = run('open-list', '--maps', none);
                expect(high.stdout).toContain('look.logo is "yes"');
                expect(high.status).toBe(1);
                expect(run('open-list', '--maps', all).status).toBe(0);
                const support = run('support', '--maps', none);
                expect(support.stderr).toMatch(
                    /refused: .*sample-game\/support\.json: look\.logo is/,
                );
                expect(support.status).toBe(1);
                expect(run('support').stderr).toMatch(/not checked.*look\.logo/);
            } finally {
                for (const dir of [games, plugin, none, all])
                    fs.rmSync(dir, { recursive: true, force: true });
            }
        },
        SPAWN_TEST_TIMEOUT_MS,
    );
});
