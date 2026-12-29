import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ProcessMemory } from '../common/console-memory.js';
import { MemorySearches } from '../common/ram-search.js';
import { snesMemoryOf, SNES_WRAM_BYTES } from './snes-memory.js';
import { createSnesPlatform } from './snes-platform.js';
import { readSnesRom, snesBuildId, snesRomSha1 } from './snes-rom.js';
import {
    fakeSnes9x,
    fakeSnesRom,
    FAKE_WRAM_MARK,
    type FakeSnes9xOptions,
} from './testing/snes-fakes.js';

const START = 0x100000n;
const SEARCH_WAIT = { timeout: 20_000, interval: 5 };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-snes-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

function processOf(bytes: Uint8Array, unreadable?: (at: number) => boolean): ProcessMemory {
    return {
        regions: () => [{ start: START, end: START + BigInt(bytes.length) }],
        read: (address, length) => {
            const at = Number(address - START);
            if (at < 0 || at + length > bytes.length || unreadable?.(at)) return null;
            return bytes.subarray(at, at + length);
        },
    };
}

function romOf(options: { hiRom?: boolean } = {}) {
    const rom = readSnesRom(fakeSnesRom(options));
    if (!rom) throw new Error('not a cartridge');
    return rom;
}

/* what the searches end in: the memory, or 'none' once both have run and found nothing */
async function attach(bytes: Uint8Array, options: FakeSnes9xOptions = {}) {
    const mem = processOf(bytes);
    const searches = new MemorySearches();
    const emptyFor = vi.spyOn(searches, 'emptyFor');
    return vi.waitFor(() => {
        const memory = snesMemoryOf(mem, romOf(options), ['snes9x'], {
            memPath: 'win32:1',
            readThroughMemory: true,
            searches,
        });
        if (memory) return memory;
        if (emptyFor.mock.calls.length > 0) return 'none';
        throw new Error('still searching');
    }, SEARCH_WAIT);
}

describe('work RAM in Snes9x', () => {
    it.each([{ hiRom: false }, { hiRom: true }])(
        "is what Snes9x's table names, not aligned to a word of its own ($hiRom HiROM)",
        async options => {
            const memory = await attach(fakeSnes9x(START, options), options);
            if (memory === 'none') throw new Error('not found');
            expect(memory.wramBase).toBe(START + 4n);
            expect(memory.byteOrder).toBe('little');
            expect(memory.read(0x7e0100n, 4)?.data).toEqual(FAKE_WRAM_MARK);
            expect(memory.read(0x7fffffn, 1)?.data).toHaveLength(1);
            expect(memory.read(0x7fffffn, 2)).toBeNull();
            expect(memory.read(0x7dffffn, 1)).toBeNull();
            expect(memory.isValidRange(0x7e0000n, SNES_WRAM_BYTES)).toBe(true);
        },
    );

    it.each([
        ['bank 7E in two places', (t: BigUint64Array) => (t[0x7e9] = START)],
        ['bank 7F somewhere else', (t: BigUint64Array) => (t[0x7ff] = START)],
        ['low RAM somewhere else', (t: BigUint64Array) => (t[1] = START)],
        ['no RAM', (t: BigUint64Array) => t.fill(0n, 0x7e0, 0x800)],
        [
            'RAM outside the process',
            (t: BigUint64Array) => {
                for (const i of [0, 1]) t[i] = 0x10n;
                t.fill(0x10n, 0x7e0, 0x7f0);
                t.fill(0x10010n, 0x7f0, 0x800);
            },
        ],
    ])('is not taken from a table with %s', async (_, spoil) => {
        expect(await attach(fakeSnes9x(START, { spoil: t => void spoil(t) }))).toBe('none');
    });

    it('is not taken from a copy of RAM no table names', async () => {
        const whole = fakeSnes9x(START);
        const copied = new Uint8Array(whole.length * 2);
        copied.set(whole);
        /* the same bytes further on, as a save state holds them: its table still names the first */
        copied.set(whole, whole.length);
        const memory = await attach(copied);
        expect(memory === 'none' ? null : memory.wramBase).toBe(START + 4n);
    });

    it('keeps the header it found while the slower second search runs', async () => {
        let now = 0;
        const searches = new MemorySearches(() => now);
        const bytes = fakeSnes9x(START);
        const memory = await vi.waitFor(() => {
            /* more than a finished search is kept for passes between any two polls */
            now += 4_999;
            const m = snesMemoryOf(processOf(bytes), romOf(), [], {
                memPath: 'win32:2',
                readThroughMemory: true,
                searches,
            });
            if (!m) throw new Error('still searching');
            return m;
        }, SEARCH_WAIT);
        expect(memory.wramBase).toBe(START + 4n);
    });
});

describe('another cartridge, or two of one', () => {
    /* ends when both have been looked for; `step` runs before each poll */
    const attachTo = (mem: ProcessMemory, searches: MemorySearches, step: () => void) =>
        vi.waitFor(() => {
            step();
            const m = snesMemoryOf(mem, romOf(), [], {
                memPath: 'win32:3',
                readThroughMemory: true,
                searches,
            });
            if (!m) throw new Error('still searching');
            return m;
        }, SEARCH_WAIT);

    it('finds the table though two headers are searched for one after the other', async () => {
        let now = 0;
        const searches = new MemorySearches(() => now);
        const bytes = fakeSnes9x(START);
        /* a copy of the file in a region as large, which no table leads to */
        const both = new Uint8Array(bytes.length * 2);
        both.set(bytes);
        both.set(fakeSnesRom(), bytes.length);
        const realHits = searches.hits.bind(searches);
        let turn = 0;
        /* the two table searches never finish within the time a finished one is kept */
        vi.spyOn(searches, 'hits').mockImplementation((key, job) => {
            const hits = realHits(key, job);
            if (!key.includes(':table:')) return hits;
            now += 3_000;
            return ++turn % 2 === 0 ? 'pending' : hits;
        });
        const memory = await attachTo(processOf(both), searches, () => {});
        expect(memory.wramBase).toBe(START + 4n);
    });

    it.each([
        [
            'another in the same place',
            (b: Uint8Array) => b.set([1, 2, 3], b.length - 0x800000 + 0x7fc0),
        ],
        [
            'the table leading elsewhere',
            (b: Uint8Array) =>
                b.fill(0, 4 + SNES_WRAM_BYTES + 4 + 64, 4 + SNES_WRAM_BYTES + 4 + 72),
        ],
    ])('reads nothing once a different game is loaded: %s', async (_, load) => {
        const bytes = fakeSnes9x(START);
        const before = Uint8Array.from(bytes);
        const memory = await attachTo(processOf(bytes), new MemorySearches(), () => {});
        expect(memory.read(0x7e0100n, 4)?.data).toEqual(FAKE_WRAM_MARK);
        load(bytes);
        expect(memory.read(0x7e0100n, 4)).toBeNull();
        /* and reads on when the first is back where it was */
        bytes.set(before);
        expect(memory.read(0x7e0100n, 4)?.data).toEqual(FAKE_WRAM_MARK);
    });

    it('is not attached to a game that has gone since its table was found', async () => {
        const bytes = fakeSnes9x(START);
        const searches = new MemorySearches();
        const realHits = searches.hits.bind(searches);
        vi.spyOn(searches, 'hits').mockImplementation((key, job) => {
            const hits = realHits(key, job);
            if (key.includes(':table:') && hits !== 'pending')
                bytes.fill(0, bytes.length - 0x800000);
            return hits;
        });
        const emptyFor = vi.spyOn(searches, 'emptyFor');
        let attached = 0;
        await vi.waitFor(() => {
            const m = snesMemoryOf(processOf(bytes), romOf(), [], {
                memPath: 'win32:4',
                readThroughMemory: true,
                searches,
            });
            if (m) attached++;
            expect(emptyFor).toHaveBeenCalled();
        }, SEARCH_WAIT);
        expect(attached).toBe(0);
    });

    it('says why when the cartridge runs twice', async () => {
        const one = fakeSnes9x(START);
        const both = new Uint8Array(one.length * 2);
        both.set(one);
        both.set(fakeSnes9x(START + BigInt(one.length)), one.length);
        const searches = new MemorySearches();
        await vi.waitFor(() => {
            let said = '';
            try {
                snesMemoryOf(processOf(both), romOf(), [], {
                    memPath: 'win32:5',
                    readThroughMemory: true,
                    searches,
                });
            } catch (e) {
                said = String(e);
            }
            expect(said).toMatch(/in 2 places.*run-ahead/);
        }, SEARCH_WAIT);
    });

    it.each([
        [0x13, 'Super FX'],
        [0x35, 'SA-1'],
    ])('is refused with a second processor (%i, %s)', (chips, name) => {
        const rom = readSnesRom(fakeSnesRom({ chips }));
        if (!rom) throw new Error('not a cartridge');
        expect(() =>
            snesMemoryOf(processOf(fakeSnes9x(START)), rom, [], { memPath: 'win32:6' }),
        ).toThrow(name);
    });

    it('with no title says nothing of another with none', () => {
        const imageOf = (title: string) =>
            createSnesPlatform({ readHead: () => fakeSnesRom({ title }) }).identify(['a.sfc']);
        const revision = (title: string, id: string) => imageOf(title)?.unverifiedRevision([id]);
        expect(revision('', 'SNES-UNTITLED.0001.v0')).toBeNull();
        expect(revision('GAME', 'SNES-GAME.0001.v0')).toMatch('SNES-GAME');
    });
});

describe('a cartridge file', () => {
    it.each([{}, { hiRom: true }, { copierHeader: true }, { hiRom: true, copierHeader: true }])(
        'is known by its header: %o',
        options => {
            const rom = readSnesRom(fakeSnesRom(options));
            expect(rom && snesBuildId(rom)).toBe('SNES-TEST-CARTRIDGE.1234.v1');
        },
    );

    it('is none when the checksum and its complement disagree, or the file is short', () => {
        const rom = fakeSnesRom();
        expect(readSnesRom(rom.subarray(0, 0x7fd0))).toBeNull();
        rom[0x7fdc] = 0;
        expect(readSnesRom(rom)).toBeNull();
    });

    it("has one sha1 with or without a copier's header", async () => {
        const [plain, dumped] = [{}, { copierHeader: true }].map((options, i) => {
            const file = path.join(dir, `${i}.sfc`);
            const bytes = fakeSnesRom(options);
            fs.writeFileSync(file, bytes);
            return { file, size: bytes.length };
        });
        if (!plain || !dumped) throw new Error('no files');
        /* a chunk smaller than the copier's header */
        expect(await snesRomSha1(dumped.file, dumped.size, 100)).toBe(
            await snesRomSha1(plain.file, plain.size),
        );
    });
});
