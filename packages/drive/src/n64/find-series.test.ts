import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findAddresses, rankNamedFirst, type Snapshot } from '../common/find.js';
import { findElf, readDecomp, runFind as runFindOver, type Decomp } from '../common/find-run.js';
import { allowsPoked, loadSeries as loadSeriesOf, snapshotsAt } from '../common/snapshot-series.js';
import { N64_SERIES } from './codes-run.js';

/* N64 series: rdram.bin snapshots, with the poke markers BizHawk runs leave (poke.ts) */
const loadSeries = (dir: string, allowPoked = false) =>
    loadSeriesOf(dir, { ...N64_SERIES, allowPoked });
const runFind = (dir: string, flags: ReadonlyMap<string, string>) =>
    runFindOver(dir, flags, N64_SERIES);
import { refsTouching } from '../common/code-refs.js';

describe('drive find on a snapshot folder', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gameslate-find-'));
    const write = (frame: string, count: number) => {
        fs.mkdirSync(path.join(dir, frame));
        const ram = Buffer.alloc(32);
        ram.writeUInt32BE(count, 8);
        fs.writeFileSync(path.join(dir, frame, 'rdram.bin'), ram);
    };
    beforeAll(() => {
        write('000700', 3);
        write('000040', 1);
        write('000100', 2);
        fs.writeFileSync(path.join(dir, 'bizhawk-log.txt'), 'end 700\n');
    });
    afterAll(() => fs.rmSync(dir, { recursive: true }));

    it('loads every snapshot in frame order and picks frames from it', () => {
        const series = loadSeries(dir);
        expect(series.map(s => s.frame)).toEqual([40, 100, 700]);
        expect(snapshotsAt(series, [700, 40]).map(s => s.frame)).toEqual([700, 40]);
        expect(() => snapshotsAt(series, [41])).toThrow(
            /no snapshot at frame 41 \(have 40, 100, 700\)/,
        );
    });

    it('refuses snapshots taken after a poke unless --poked allow', () => {
        const poked = path.join(dir, '000100', 'poked.json');
        fs.writeFileSync(
            poked,
            '{"pokes":[{"frame":50,"type":"u32","address":"0x80000008","value":2,"hold":false}]}',
        );
        try {
            expect(() => loadSeries(dir)).toThrow(/snapshots taken after a poke \(frames 100;/);
            expect(() => runFind(dir, new Map([['values', '1,2,3']]))).toThrow(/--poked allow/);
            expect(loadSeries(dir, true).map(s => s.frame)).toEqual([40, 100, 700]);
        } finally {
            fs.rmSync(poked);
        }
        expect(allowsPoked(new Map([['poked', 'allow']]))).toBe(true);
        expect(allowsPoked(new Map())).toBe(false);
        expect(() => allowsPoked(new Map([['poked', 'yes']]))).toThrow(/takes "allow"/);
    });

    /* a run that failed while filing leaves post-poke frames without poked.json (review, 2026-12-08) */
    it("refuses a frame after the run's first poke even when it carries no poked.json", () => {
        const pokes = path.join(dir, 'pokes.json');
        fs.writeFileSync(
            pokes,
            '{"pokes":[{"frame":100,"type":"u32","address":"0x80000008","value":2,"hold":false}]}',
        );
        try {
            expect(() => loadSeries(dir)).toThrow(/after a poke \(frames 700;/);
            expect(loadSeries(dir, true)).toHaveLength(3);
        } finally {
            fs.rmSync(pokes);
        }
    });

    it('prints the ranked candidates and exits 0, or 1 when nothing matches', () => {
        const out: string[] = [];
        const original = process.stdout.write.bind(process.stdout);
        process.stdout.write = (chunk: string | Uint8Array) => {
            out.push(String(chunk));
            return true;
        };
        try {
            expect(runFind(dir, new Map([['values', '1,2,3']]))).toBe(0);
            expect(runFind(dir, new Map([['values', '1,2,4']]))).toBe(1);
        } finally {
            process.stdout.write = original;
        }
        expect(out.join('')).toContain('#1  0x80000008  u32/s32  1 → 2 → 3');
        expect(() => runFind(dir, new Map([['limit', '5']]))).toThrow(/--values or --changes/);
    });

    it("finds a decomp's one ELF, and refuses a choice it can't make", () => {
        const decomp = path.join(dir, 'decomp');
        fs.mkdirSync(path.join(decomp, 'build', 'us'), { recursive: true });
        expect(() => findElf(decomp)).toThrow(/holds 0 \.elf files/);
        fs.writeFileSync(path.join(decomp, 'build', 'us', 'game.elf'), '');
        expect(findElf(decomp)).toBe(path.join(decomp, 'build', 'us', 'game.elf'));
        fs.writeFileSync(path.join(decomp, 'build', 'other.elf'), '');
        expect(() => findElf(decomp)).toThrow(/holds 2 \.elf files/);
        expect(findElf('/x/game.elf')).toBe('/x/game.elf');
    });
});

/*
 * Acceptance: rediscover Yoshi's Story's known addresses (gameslate-n64's ys-addresses.ts) from
 * Bobmario511's 100% TAS replayed in BizHawk 2.9.1 (`drive tas --emulator bizhawk`, the Core 1
 * deviation copy, docs/emulator-driving.md). The snapshots are game data, so this runs only on a
 * machine that made them. With the triage decomp's build and a MIPS objdump
 * (YS_DECOMP, MIPS_OBJDUMP), the code-named ranking is checked too.
 */
const YS_SNAPSHOTS = path.join(
    os.homedir(),
    '.cache/gameslate/snapshots/b13072fef6c6df48c07d8822c01e5bc59036f6da/98290d4231ce-bizhawk-2.9.1',
);
const FRUIT = 0x800f89d0;
const MELONS = 0x800f8960;
const SCORE = 0x800f8950;
const PAGE = 0x800f8dfc;
const LEVEL = 0x800f8dfd;
/* page and level at each of the run's 23 snapshots, read off BizHawk's screenshots */
const PAGES = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2];
const LEVELS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
/* a search over all 23 snapshots' RDRAM takes seconds (about 8 in a full check), not a budget */
const WHOLE_RUN_TIMEOUT_MS = 60_000;

describe.runIf(fs.existsSync(path.join(YS_SNAPSHOTS, '004000', 'rdram.bin')))(
    "drive find rediscovers Yoshi's Story's addresses",
    () => {
        let series: Snapshot[] = [];
        beforeAll(() => {
            series = loadSeries(YS_SNAPSHOTS);
        });
        const addresses = (found: ReadonlyArray<{ address: number }>) => found.map(c => c.address);

        it(
            'fruit and melons: 10 → 19 → 30 through 1-1 (every fruit a melon)',
            () => {
                const at = snapshotsAt(series, [4000, 4700, 7200]);
                const found = findAddresses(at, series, { kind: 'values', values: [10, 19, 30] });
                expect(addresses(found).slice(0, 2).sort()).toEqual([MELONS, FRUIT]);
                expect(found[0]).toMatchObject({ width: 4, values: [10, 19, 30] });
            },
            WHOLE_RUN_TIMEOUT_MS,
        );

        it(
            'score: 165 → 570 → 1395, alone',
            () => {
                const at = snapshotsAt(series, [4000, 4700, 7200]);
                const found = findAddresses(at, series, {
                    kind: 'values',
                    values: [165, 570, 1395],
                });
                expect(addresses(found)).toEqual([SCORE]);
            },
            WHOLE_RUN_TIMEOUT_MS,
        );

        it(
            'page and level, across the whole run',
            () => {
                expect(series).toHaveLength(PAGES.length);
                const pages = findAddresses(series, series, { kind: 'values', values: PAGES });
                expect(addresses(pages)).toContain(PAGE);
                expect(pages.find(c => c.address === PAGE)?.width).toBe(1);
                const levels = findAddresses(series, series, { kind: 'values', values: LEVELS });
                expect(addresses(levels)).toContain(LEVEL);
            },
            WHOLE_RUN_TIMEOUT_MS,
        );

        const decompDir = process.env.YS_DECOMP;
        const objdump = process.env.MIPS_OBJDUMP;
        describe.runIf(decompDir && objdump)('with the decomp', () => {
            let decomp: Decomp | undefined;
            beforeAll(() => {
                if (decompDir && objdump) decomp = readDecomp(decompDir, objdump);
            });
            const named = (c: { address: number; width: number }) =>
                decomp ? refsTouching(decomp.refs, c.address, c.width).length > 0 : false;

            it(
                'ranks the level first and the page among the first two',
                () => {
                    const levels = findAddresses(series, series, {
                        kind: 'values',
                        values: LEVELS,
                    });
                    expect(addresses(rankNamedFirst(levels, named))[0]).toBe(LEVEL);
                    const pages = findAddresses(series, series, { kind: 'values', values: PAGES });
                    expect(addresses(rankNamedFirst(pages, named)).slice(0, 2)).toContain(PAGE);
                },
                WHOLE_RUN_TIMEOUT_MS,
            );

            it('names the code that stores the fruit count', () => {
                const refs = decomp ? refsTouching(decomp.refs, FRUIT, 4) : [];
                /* the level start zeroes it (8006D088) */
                expect(refs).toContainEqual(
                    expect.objectContaining({
                        op: 'sw',
                        at: 0x8006d088,
                        function: 'func_8006CFC0',
                    }),
                );
            });
        });
    },
);
