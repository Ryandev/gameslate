import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { initPlugin } from '../../build/init-plugin.mjs';
import { REPOSITORY_REFUSED, repositoryAddress, writePluginQr } from '../../build/plugin-qr.mjs';
import { SDK_API } from '../index.js';

/*
 * PLUGINS-105: the QR code's content is exactly the repository's address. The decoder below is
 * written apart from the encoder (it shares nothing with it but the standard's tables, which were
 * also checked against the `qrcode` package's matrices for versions 2 to 10): it reads the format,
 * unmasks, de-interleaves, checks every block's Reed-Solomon syndromes are zero, and reads the bytes.
 */
const ROOT = path.resolve(__dirname, '../../../..');
const BIN = path.join(ROOT, 'packages/sdk/bin/mabel-plugin.mjs');

/* level M: data codewords, error codewords per block, [blocks, data per block] groups */
const LEVEL_M: Record<number, { ec: number; groups: Array<[number, number]> }> = {
    2: { ec: 16, groups: [[1, 28]] },
    3: { ec: 26, groups: [[1, 44]] },
    4: { ec: 18, groups: [[2, 32]] },
    5: { ec: 24, groups: [[2, 43]] },
    6: { ec: 16, groups: [[4, 27]] },
    7: { ec: 18, groups: [[4, 31]] },
    8: {
        ec: 22,
        groups: [
            [2, 38],
            [2, 39],
        ],
    },
    9: {
        ec: 22,
        groups: [
            [3, 36],
            [2, 37],
        ],
    },
    10: {
        ec: 26,
        groups: [
            [4, 43],
            [1, 44],
        ],
    },
};

const MASKS: Array<(r: number, c: number) => boolean> = [
    (r, c) => (r + c) % 2 === 0,
    r => r % 2 === 0,
    (_r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** The modules an SVG of the code draws (its path of runs), without the quiet zone. */
function matrixOfSvg(svg: string): boolean[][] {
    const viewBox = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
    expect(viewBox).not.toBeNull();
    const quiet = 4;
    const size = Number(viewBox?.[1]) - 2 * quiet;
    const rows = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    for (const run of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
        const [c, r, length] = [Number(run[1]) - quiet, Number(run[2]) - quiet, Number(run[3])];
        for (let i = 0; i < length; i++) rows[r]![c + i] = true;
    }
    return rows;
}

const EXP: number[] = [];
const LOG: number[] = [];
{
    let x = 1;
    for (let i = 0; i < 255; i++) {
        EXP[i] = x;
        LOG[x] = i;
        x = x << 1 >= 256 ? (x << 1) ^ 0x11d : x << 1;
    }
}
const times = (a: number, b: number) => (a === 0 || b === 0 ? 0 : EXP[(LOG[a]! + LOG[b]!) % 255]!);

/** Whether a module is not data: finders, format, timing, version and alignment squares. */
function functionTest(n: number): (r: number, c: number) => boolean {
    const version = (n - 17) / 4;
    const centres = [6];
    const count = Math.floor(version / 7) + 2;
    const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
    for (let i = 0; i <= count - 2; i++) centres.splice(1, 0, n - 7 - i * step);
    const last = centres[centres.length - 1]!;
    const nearAlignment = (r: number, c: number) =>
        centres.some(cr =>
            centres.some(cc => {
                const onFinder =
                    (cr === 6 && (cc === 6 || cc === last)) || (cc === 6 && cr === last);
                return !onFinder && Math.abs(r - cr) <= 2 && Math.abs(c - cc) <= 2;
            }),
        );
    return (r, c) =>
        (r < 9 && c < 9) ||
        (r < 9 && c >= n - 8) ||
        (r >= n - 8 && c < 9) ||
        r === 6 ||
        c === 6 ||
        (version >= 7 && ((r < 6 && c >= n - 11) || (c < 6 && r >= n - 11))) ||
        nearAlignment(r, c);
}

/** The mask number, from the first copy of the format (15 bits, then the standard's xor). */
function maskOf(matrix: boolean[][]): number {
    const cells: Array<[number, number]> = [];
    for (let i = 0; i < 15; i++)
        cells.push(i < 6 ? [i, 8] : i < 8 ? [i + 1, 8] : i === 8 ? [8, 7] : [8, 14 - i]);
    const raw = cells.reduce((sum, [r, c], i) => sum | ((matrix[r]![c]! ? 1 : 0) << i), 0);
    const format = raw ^ 0x5412;
    expect(format >> 13).toBe(0);
    return (format >> 10) & 7;
}

/** The text a QR code (byte mode, level M, versions 2 to 10) holds; throws when an error-correction check fails. */
function decode(matrix: boolean[][]): string {
    const n = matrix.length;
    const version = (n - 17) / 4;
    const at = (r: number, c: number) => matrix[r]![c]!;
    const mask = maskOf(matrix);
    const isFunction = functionTest(n);
    const bits: number[] = [];
    let upward = true;
    for (let right = n - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let i = 0; i < n; i++) {
            const r = upward ? n - 1 - i : i;
            for (const c of [right, right - 1]) {
                if (isFunction(r, c)) continue;
                bits.push(at(r, c) !== MASKS[mask]!(r, c) ? 1 : 0);
            }
        }
        upward = !upward;
    }
    const words: number[] = [];
    for (let i = 0; i + 8 <= bits.length; i += 8)
        words.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

    const { ec, groups } = LEVEL_M[version]!;
    const sizes = groups.flatMap(([blocks, size]) => new Array<number>(blocks).fill(size));
    const blocks = sizes.map(() => [] as number[]);
    const longest = Math.max(...sizes);
    let next = 0;
    for (let i = 0; i < longest; i++)
        sizes.forEach((size, b) => {
            if (i < size) blocks[b]!.push(words[next++]!);
        });
    for (let i = 0; i < ec; i++) blocks.forEach(block => block.push(words[next++]!));
    for (const block of blocks) {
        for (let root = 0; root < ec; root++) {
            const syndrome = block.reduce((acc, word) => times(acc, EXP[root]!) ^ word, 0);
            expect(syndrome, `block error correction at root ${root}`).toBe(0);
        }
    }
    const data = blocks.flatMap((block, b) => block.slice(0, sizes[b]));
    const dataBits = data.flatMap(word =>
        Array.from({ length: 8 }, (_, i) => (word >> (7 - i)) & 1),
    );
    const read = (from: number, length: number) =>
        dataBits.slice(from, from + length).reduce((a, b) => (a << 1) | b, 0);
    expect(read(0, 4)).toBe(0b0100);
    const lengthBits = version < 10 ? 8 : 16;
    const length = read(4, lengthBits);
    const bytes = Array.from({ length }, (_, i) => read(4 + lengthBits + 8 * i, 8));
    return Buffer.from(bytes).toString('utf8');
}

function pluginDir(repository: unknown): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-qr-'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', repository }));
    return dir;
}

const drawn = (address: string): string => {
    const dir = pluginDir(address);
    const { file } = writePluginQr({ dir });
    return fs.readFileSync(file, 'utf8');
};

describe('PLUGINS-105: the plugin toolkit draws the code of the repository address', () => {
    it('PLUGINS-105: the drawn code decodes back to exactly the address, with its error correction whole', () => {
        const addresses = [
            'https://github.com/mabelguide/mabelguide-n64',
            'https://github.com/a/b',
            'https://github.com/some-third-party/their-plugin.name_1',
            `https://github.com/${'o'.repeat(39)}/${'r'.repeat(100)}`,
        ];
        for (const address of addresses) expect(decode(matrixOfSvg(drawn(address)))).toBe(address);
    });

    it('PLUGINS-105: the drawing is always the same bytes, is a plain SVG and holds no reference', () => {
        const address = 'https://github.com/mabelguide/mabelguide-n64';
        const svg = drawn(address);
        expect(drawn(address)).toBe(svg);
        expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /);
        expect(svg).not.toMatch(/<script|href|<image|https?:\/\/(?!www\.w3\.org)/);
    });

    it('PLUGINS-105: any form but exactly https://github.com/<owner>/<repo> is refused with one fixed sentence', () => {
        const refused: unknown[] = [
            undefined,
            '',
            42,
            {},
            'https://github.com/o/r.git',
            'https://github.com/o/r/',
            'https://github.com/o/r?x=1',
            'https://github.com/o/r#x',
            'https://github.com/o/r/tree/main',
            'https://github.com/o',
            'http://github.com/o/r',
            'https://gitlab.com/o/r',
            'https://user@github.com/o/r',
            'https://user:pw@github.com/o/r',
            'https://github.com.evil.example/o/r',
            'https://github.com/o/..',
            'https://github.com/-o/r',
            'git+https://github.com/o/r.git',
            'github:o/r',
            'o/r',
            ' https://github.com/o/r',
            'https://github.com/o/r\n',
            'https://github.com/o/r%20x',
            'https://github.com/ö/r',
        ];
        for (const repository of refused)
            expect(() => repositoryAddress({ repository }), JSON.stringify(repository)).toThrow(
                REPOSITORY_REFUSED,
            );
        expect(() => repositoryAddress(null)).toThrow(REPOSITORY_REFUSED);
        expect(
            repositoryAddress({ repository: { type: 'git', url: 'https://github.com/o/r' } }),
        ).toBe('https://github.com/o/r');
    });

    it("PLUGINS-105: qr --check says a file that is not the address's code is stale, and writing mends it", () => {
        const dir = pluginDir('https://github.com/o/r');
        expect(writePluginQr({ dir, check: true }).state).toBe('stale');
        expect(writePluginQr({ dir }).state).toBe('written');
        expect(writePluginQr({ dir, check: true }).state).toBe('current');
        fs.writeFileSync(
            path.join(dir, 'package.json'),
            JSON.stringify({ repository: 'https://github.com/o/s' }),
        );
        expect(writePluginQr({ dir, check: true }).state).toBe('stale');
    });

    it('PLUGINS-105: the command exits 1 with the fixed sentence for a repository of another form, 0 for a good one', () => {
        const bad = spawnSync('node', [BIN, 'qr', pluginDir('git+https://github.com/o/r.git')], {
            encoding: 'utf8',
        });
        expect(bad.status).toBe(1);
        expect(bad.stderr).toContain(REPOSITORY_REFUSED);
        const good = spawnSync('node', [BIN, 'qr', pluginDir('https://github.com/o/r')], {
            encoding: 'utf8',
        });
        expect(good.status).toBe(0);
        expect(good.stdout).toContain('written');
    });

    it('PLUGINS-105: a new plugin ships the code of its own repository, its README shows it, its check and release page use it', () => {
        const dir = path.join(
            fs.mkdtempSync(path.join(os.tmpdir(), 'gs-qr-init-')),
            'mabelguide-demo',
        );
        initPlugin({
            dir,
            id: 'demo',
            name: 'Demo',
            sdkApi: SDK_API,
            sdkVersion: '9.9.9',
            coreVersion: '2.3.0',
        });
        const pkg: { repository: string; scripts: Record<string, string> } = JSON.parse(
            fs.readFileSync(path.join(dir, 'package.json'), 'utf8'),
        );
        expect(pkg.repository).toBe('https://github.com/mabelguide/mabelguide-demo');
        expect(decode(matrixOfSvg(fs.readFileSync(path.join(dir, 'docs/qr.svg'), 'utf8')))).toBe(
            pkg.repository,
        );
        expect(fs.readFileSync(path.join(dir, 'README.md'), 'utf8')).toContain('](docs/qr.svg)');
        expect(pkg.scripts['check:run']).toContain('mabel-plugin qr . --check');
        const release = fs.readFileSync(path.join(dir, '.github/workflows/release.yml'), 'utf8');
        expect(release).toMatch(/raw\/%s\/docs\/qr\.svg\)\\n' "\$REPO" "\$TAG" >> page\/body\.md/);
    });

    it("PLUGINS-105: a plugin made for another owner's repository holds that address, not ours", () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-qr-own-')), 'theirs');
        initPlugin({
            dir,
            id: 'demo',
            name: 'Demo',
            sdkApi: SDK_API,
            sdkVersion: '9.9.9',
            coreVersion: '2.3.0',
            repository: 'https://github.com/someone/their-plugin',
        });
        const pkg: { repository: string } = JSON.parse(
            fs.readFileSync(path.join(dir, 'package.json'), 'utf8'),
        );
        expect(pkg.repository).toBe('https://github.com/someone/their-plugin');
        expect(decode(matrixOfSvg(fs.readFileSync(path.join(dir, 'docs/qr.svg'), 'utf8')))).toBe(
            'https://github.com/someone/their-plugin',
        );
        expect(fs.readFileSync(path.join(dir, 'README.md'), 'utf8')).toContain(
            '`https://github.com/someone/their-plugin`',
        );
        const refused = () =>
            initPlugin({
                dir: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-qr-bad-')), 'x'),
                id: 'demo',
                name: 'Demo',
                sdkApi: SDK_API,
                sdkVersion: '9.9.9',
                coreVersion: '2.3.0',
                repository: 'https://example.com/x/y',
            });
        expect(refused).toThrow(REPOSITORY_REFUSED);
    });

    it('PLUGINS-105: init without --repository says the address is ours and has to be theirs', () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-qr-say-')), 'p');
        const run = spawnSync(process.execPath, [BIN, 'init', dir, '--id', 'demo'], {
            encoding: 'utf8',
        });
        expect(run.status).toBe(0);
        expect(run.stdout).toMatch(
            /is ours: it has to be your own https:\/\/github\.com\/<owner>\/<repo>/,
        );
        const given = spawnSync(
            process.execPath,
            [
                BIN,
                'init',
                path.join(path.dirname(dir), 'q'),
                '--id',
                'demo',
                '--repository',
                'https://github.com/a/b',
            ],
            { encoding: 'utf8' },
        );
        expect(given.status).toBe(0);
        expect(given.stdout).not.toMatch(/is ours/);
    });

    describe('the release page step', () => {
        const template = fs.readFileSync(
            path.join(ROOT, 'packages/sdk/template/github/workflows/release.yml'),
            'utf8',
        );
        const step =
            /- name: Add the QR code to the release's page\n[^]*?run: \|\n((?: {10}.*\n)+)/.exec(
                template,
            );
        const script = (step?.[1] ?? '').replace(/^ {10}/gm, '');
        const runWith = (repository: string, repo: string) => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-qr-step-'));
            fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ repository }));
            fs.mkdirSync(path.join(dir, 'page'));
            const run = spawnSync('bash', ['-c', script], {
                cwd: dir,
                encoding: 'utf8',
                env: { PATH: process.env['PATH'] ?? '', REPO: repo, TAG: 'v1.0.0' },
            });
            const body = path.join(dir, 'page/body.md');
            return { run, body: fs.existsSync(body) ? fs.readFileSync(body, 'utf8') : '' };
        };

        it("PLUGINS-105: the release's page gets its code when package.json names the repository it is released from", () => {
            expect(script).not.toBe('');
            const { run, body } = runWith(
                'https://github.com/someone/their-plugin',
                'someone/their-plugin',
            );
            expect(run.status).toBe(0);
            expect(body).toContain(
                'https://github.com/someone/their-plugin/raw/v1.0.0/docs/qr.svg',
            );
        });

        it('PLUGINS-105: a release of another repository than package.json names stops, naming both', () => {
            const { run, body } = runWith(
                'https://github.com/mabelguide/mabelguide-demo',
                'someone/their-plugin',
            );
            expect(run.status).not.toBe(0);
            expect(run.stderr).toContain('https://github.com/mabelguide/mabelguide-demo');
            expect(run.stderr).toContain('https://github.com/someone/their-plugin');
            expect(body).toBe('');
        });
    });
});
