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
    FAKE_SNES9X_BYTES,
    fakeCartridgeRamByte,
    fakeChipByte,
    fakeSnes9x,
    fakeSnesRom,
    FAKE_WRAM_MARK,
    SA1,
    type FakeRomOptions,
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

function romOf(options: FakeRomOptions = {}) {
    const rom = readSnesRom(fakeSnesRom(options));
    if (!rom) throw new Error('not a cartridge');
    return rom;
}

/* what the searches end in: the memory, or 'none' once both have run and found nothing */
async function attach(
    bytes: Uint8Array,
    options: FakeSnes9xOptions = {},
    unreadable?: (at: number) => boolean,
) {
    const mem = processOf(bytes, unreadable);
    const { hiRom, sa1, ramSize = SA1.ramSize } = options;
    const rom = romOf({ hiRom, ...(sa1 ? { ...SA1, ramSize } : {}) });
    const searches = new MemorySearches();
    const emptyFor = vi.spyOn(searches, 'emptyFor');
    return vi.waitFor(() => {
        const memory = snesMemoryOf(mem, rom, ['snes9x'], {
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
        "SETTINGS-855: is what Snes9x's table names, not aligned to a word of its own ($hiRom HiROM)",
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
    ])('SETTINGS-855: is not taken from a table with %s', async (_, spoil) => {
        expect(await attach(fakeSnes9x(START, { spoil: t => void spoil(t) }))).toBe('none');
    });

    it('SETTINGS-855: is not taken from a copy of RAM no table names', async () => {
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
    ])('SETTINGS-856: reads nothing once a different game is loaded: %s', async (_, load) => {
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

    it('SETTINGS-855: searches for one table at a time, however many headers there are', async () => {
        const bytes = fakeSnes9x(START);
        const three = new Uint8Array(bytes.length * 3);
        three.set(bytes);
        three.set(fakeSnesRom(), bytes.length);
        three.set(fakeSnesRom(), bytes.length * 2);
        const searches = new MemorySearches();
        const realHits = searches.hits.bind(searches);
        const running = new Set<string>();
        const tables = new Set<string>();
        let most = 0;
        vi.spyOn(searches, 'hits').mockImplementation((key, job) => {
            const hits = realHits(key, job);
            if (key.includes(':table:')) tables.add(key);
            if (hits === 'pending') running.add(key);
            else running.delete(key);
            most = Math.max(most, running.size);
            return hits;
        });
        const memory = await attachTo(processOf(three), searches, () => {});
        expect(memory.wramBase).toBe(START + 4n);
        expect(tables.size).toBe(3);
        expect(most).toBe(1);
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

    it('SETTINGS-855: says why when the cartridge runs twice', async () => {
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

    it('SETTINGS-854: is refused with a Super FX chip', () => {
        const rom = romOf({ chips: 0x13 });
        expect(() =>
            snesMemoryOf(processOf(fakeSnes9x(START)), rom, [], { memPath: 'win32:6' }),
        ).toThrow('Super FX');
    });

    it('with no title says nothing of another with none', () => {
        const imageOf = (title: string) =>
            createSnesPlatform({ readHead: () => fakeSnesRom({ title }) }).identify(['a.sfc']);
        const revision = (title: string, id: string) => imageOf(title)?.unverifiedRevision([id]);
        expect(revision('', 'SNES-UNTITLED.0001.v0')).toBeNull();
        expect(revision('GAME', 'SNES-GAME.0001.v0')).toMatch('SNES-GAME');
    });
});

/* the chip's 2 KB and the cartridge's 32 KB, by the console's own addresses */
const CHIP = 0x3000n;
const CHIP_BYTES = 0x800;
const CARTRIDGE_RAM = 0x400000n;
const CARTRIDGE_RAM_BYTES = 0x8000;

/* where a fake Snes9x has the cartridge's RAM, from its start */
const CARTRIDGE_RAM_AT = FAKE_SNES9X_BYTES - 0x800000 + 0x700000;

describe("an SA-1 cartridge's two areas", () => {
    const sa1 = async (options: Pick<FakeSnes9xOptions, 'ramSize' | 'spoil'> = {}) =>
        attach(fakeSnes9x(START, { sa1: true, ...options }), { sa1: true, ...options });
    const found = async () => {
        const memory = await sa1();
        if (memory === 'none') throw new Error('not found');
        return memory;
    };

    it.each([
        ['the chip’s own RAM', CHIP, CHIP_BYTES, fakeChipByte],
        ['the cartridge’s RAM', CARTRIDGE_RAM, CARTRIDGE_RAM_BYTES, fakeCartridgeRamByte],
    ])('SETTINGS-880: %s is read from end to end, and nothing beside it', async (...area) => {
        const [, address, length, byteAt] = area;
        const memory = await found();
        const whole = Uint8Array.from({ length }, (_, i) => byteAt(i));
        expect(memory.read(address, length)?.data).toEqual(whole);
        const last = address + BigInt(length) - 1n;
        expect(memory.read(last, 1)?.data).toEqual(Uint8Array.of(byteAt(length - 1)));
        for (const [at, bytes] of [
            [address - 1n, 1],
            [address - 1n, 2],
            [last, 2],
            [last + 1n, 1],
        ] as const) {
            expect(memory.isValidRange(at, bytes)).toBe(false);
            expect(memory.read(at, bytes)).toBeNull();
        }
    });

    it('SETTINGS-880: work RAM is read as in any game', async () => {
        const memory = await found();
        expect(memory.wramBase).toBe(START + 4n);
        expect(memory.read(0x7e0100n, 4)?.data).toEqual(FAKE_WRAM_MARK);
    });

    it('SETTINGS-880: a cartridge with no such chip has neither area', async () => {
        const memory = await attach(fakeSnes9x(START));
        if (memory === 'none') throw new Error('not found');
        expect(memory.isValidRange(CHIP, 1)).toBe(false);
        expect(memory.read(CARTRIDGE_RAM, 1)).toBeNull();
    });

    it('SETTINGS-880: a cartridge whose header gives it no RAM has only the chip’s', async () => {
        const memory = await sa1({ ramSize: 0 });
        if (memory === 'none') throw new Error('not found');
        expect(memory.read(CHIP, 1)?.data).toEqual(Uint8Array.of(fakeChipByte(0)));
        expect(memory.isValidRange(CARTRIDGE_RAM, 1)).toBe(false);
        expect(memory.read(CARTRIDGE_RAM, 1)).toBeNull();
    });

    it.each([
        ['32 KB', 5],
        ['128 KB, the most', 7],
    ])('SETTINGS-880: %s is read though the table repeats itself after it', async (_, ramSize) => {
        /* as older Snes9x has it: banks 42 and 43 are 40 and 41 again */
        const spoil = (t: BigUint64Array) => t.copyWithin(0x420, 0x400, 0x420);
        const memory = await sa1({ ramSize, spoil });
        if (memory === 'none') throw new Error('not found');
        const last = 1024 * 2 ** ramSize - 1;
        expect(memory.read(CARTRIDGE_RAM + BigInt(last), 1)?.data).toEqual(
            Uint8Array.of(fakeCartridgeRamByte(last)),
        );
        expect(memory.isValidRange(CARTRIDGE_RAM + BigInt(last), 2)).toBe(false);
    });

    it('SETTINGS-880: is not taken while an area named can’t be read', async () => {
        const at = CARTRIDGE_RAM_AT;
        const isRam = (a: number) => a === at;
        expect(await attach(fakeSnes9x(START, { sa1: true }), { sa1: true }, isRam)).toBe('none');
    });

    it('SETTINGS-880: says it is the cartridge’s own memory that is missing, not Snes9x', async () => {
        const spoil = (t: BigUint64Array) => t.fill(0n, 0x400, 0x440);
        const mem = processOf(fakeSnes9x(START, { sa1: true, spoil }));
        const rom = romOf(SA1);
        let now = 0;
        const searches = new MemorySearches(() => now);
        const emptyFor = vi.spyOn(searches, 'emptyFor');
        const look = () =>
            snesMemoryOf(mem, rom, [], { memPath: 'win32:9', readThroughMemory: true, searches });
        /* the search answers in its own time; only its last look throws, and the words are what is under test */
        const saidOnceAsked = async (times: number): Promise<string | null> =>
            vi.waitFor(() => {
                let said: string | null = null;
                try {
                    look();
                } catch (error) {
                    if (!(error instanceof Error)) throw error;
                    said = error.message;
                }
                if (emptyFor.mock.calls.length < times) throw new Error('still searching');
                return said;
            }, SEARCH_WAIT);
        expect(await saidOnceAsked(1)).toBeNull();
        now = 60_000;
        expect(await saidOnceAsked(2)).toMatch(/was found, but not the cartridge's own memory/);
    });

    it.each<[string, (t: BigUint64Array) => void, number?]>([
        ['the chip’s RAM in two places', t => (t[0xbf3] = START)],
        ['no RAM for the chip', t => [0x3, 0x3f3, 0x803, 0xbf3].forEach(i => (t[i] = 0n))],
        ['the cartridge’s RAM in two places', t => (t[0x40f] = START)],
        ['its second bank somewhere else', t => t.fill(START, 0x410, 0x420), 7],
        ['no RAM of the cartridge’s', t => t.fill(0n, 0x400, 0x440)],
    ])('SETTINGS-880: is not taken from a table with %s', async (_, spoil, ramSize = 5) => {
        expect(await sa1({ spoil, ramSize })).toBe('none');
    });

    it('SETTINGS-880: a size of cartridge RAM no SA-1 has is refused, not read past', () => {
        const rom = romOf({ ...SA1, ramSize: 8 });
        expect(() =>
            snesMemoryOf(processOf(fakeSnes9x(START)), rom, [], { memPath: 'win32:8' }),
        ).toThrow(/256 KB/);
    });
});

/* The table's place in a fake Snes9x, and its cartridge's room */
const TABLE_AT = 4 + SNES_WRAM_BYTES + 4;
const ROOM_AT = FAKE_SNES9X_BYTES - 0x800000;

/* Close Content, and a game loaded again, in the same RetroArch: what its memory holds changes
 * under a session already reading. `far` is memory the process maps later. */
describe('a game loaded again while it is read (SETTINGS-856)', () => {
    const FAR = 0x40000000n;
    async function reading(options: { sa1?: boolean } = {}) {
        const bytes = fakeSnes9x(START, options);
        const rom = romOf(options.sa1 ? SA1 : {});
        let far: Uint8Array | null = null;
        /* the mappings as last listed, as the Linux reader keeps them */
        let farListed = false;
        const near = processOf(bytes);
        const mem: ProcessMemory = {
            regions: () => near.regions(),
            read: (address, length) => {
                if (address < FAR) return near.read(address, length);
                if (address >= 1n << 64n) throw new RangeError('no 64-bit address');
                const at = Number(address - FAR);
                return far && farListed ? far.subarray(at, at + length) : null;
            },
            refreshMappings: () => {
                farListed = far !== null;
            },
        };
        /* what happens the next time a single byte is read, once: only the game's own reads are */
        let during: (() => void) | null = null;
        const read = mem.read.bind(mem);
        mem.read = (address, length) => {
            const got = read(address, length)?.slice() ?? null;
            if (length === 1) {
                during?.();
                during = null;
            }
            return got;
        };
        let now = 1_000;
        const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
        const searches = new MemorySearches(() => now);
        const memory = await vi.waitFor(() => {
            const m = snesMemoryOf(mem, rom, [], {
                memPath: 'win32:7',
                readThroughMemory: true,
                searches,
            });
            if (!m) throw new Error('still searching');
            return m;
        }, SEARCH_WAIT);
        const table = new BigUint64Array(bytes.buffer, TABLE_AT, 0x1000);
        return {
            memory,
            table,
            bytes,
            mapFar: (b: Uint8Array) => (far = b),
            wait: (ms: number) => (now += ms),
            duringRead: (then: () => void) => (during = then),
            read: () => memory.read(0x7e0100n, 4)?.data ?? null,
            restore: () => clock.mockRestore(),
        };
    }

    /* every pointer into the cartridge's old room leads to the new one */
    const moveRoom = (table: BigUint64Array, to: bigint) => {
        const old = START + BigInt(ROOM_AT);
        for (const [i, p] of table.entries()) if (p >= old - 0x8000n) table[i] = p - old + to;
    };

    it('SETTINGS-856: reads on when only the cartridge moved, to memory mapped since', async () => {
        const g = await reading();
        try {
            g.mapFar(fakeSnesRom());
            g.bytes.fill(0, ROOM_AT);
            moveRoom(g.table, FAR);
            expect(g.read()).toEqual(FAKE_WRAM_MARK);
            g.wait(60_000);
            expect(g.memory.isGone()).toBe(false);
        } finally {
            g.restore();
        }
    });

    it('SETTINGS-881: an SA-1 game’s areas are read where they are now, not where they were', async () => {
        const g = await reading({ sa1: true });
        try {
            const mark = (address: bigint) => g.memory.read(address, 1)?.data[0];
            expect(mark(CHIP)).toBe(fakeChipByte(0));
            /* the whole room moved, and what is left at the old place is another game's */
            const room = g.bytes.slice(ROOM_AT);
            g.mapFar(room);
            g.bytes.fill(0xee, ROOM_AT);
            moveRoom(g.table, FAR);
            expect(mark(CHIP)).toBe(fakeChipByte(0));
            expect(mark(CARTRIDGE_RAM)).toBe(fakeCartridgeRamByte(0));
        } finally {
            g.restore();
        }
    });

    it.each<[string, bigint, (t: BigUint64Array) => void]>([
        ['the chip’s RAM', CHIP, t => (t[0x3] = 0n)],
        ['the cartridge’s RAM', CARTRIDGE_RAM, t => t.fill(0n, 0x400, 0x410)],
        ['the chip’s RAM, for no pointer', CHIP, t => t.fill(-1n)],
        ['the cartridge’s, for no pointer', CARTRIDGE_RAM + 1n, t => t.fill(-1n, 0x400, 0x440)],
    ])('SETTINGS-881: %s gives nothing while the table doesn’t name it', async (_, at, drop) => {
        const g = await reading({ sa1: true });
        try {
            expect(g.memory.read(at, 1)).not.toBeNull();
            drop(g.table);
            expect(g.memory.read(at, 1)).toBeNull();
        } finally {
            g.restore();
        }
    });

    it('SETTINGS-881: another SA-1 game’s areas are never given as this one’s', async () => {
        const g = await reading({ sa1: true });
        try {
            /* the table still names work RAM and both areas, but leads to another header */
            const at = ROOM_AT + 0x7fc0;
            g.bytes[at] = (g.bytes[at] ?? 0) + 1;
            expect(g.memory.read(CHIP, 1)).toBeNull();
            expect(g.memory.read(CARTRIDGE_RAM, 1)).toBeNull();
        } finally {
            g.restore();
        }
    });

    it.each<[string, bigint, (t: BigUint64Array) => void]>([
        ['the chip’s RAM', CHIP, t => (t[0x3] = FAR)],
        ['the cartridge’s RAM', CARTRIDGE_RAM, t => t.fill(FAR, 0x400, 0x410)],
    ])('SETTINGS-881: what was read of %s while it moved is not given', async (_, at, move) => {
        const g = await reading({ sa1: true });
        try {
            g.duringRead(() => move(g.table));
            expect(g.memory.read(at, 1)).toBeNull();
        } finally {
            g.restore();
        }
    });

    it.each<[string, (t: BigUint64Array) => void]>([
        ['bank 7E', t => t.fill(FAR, 0x7e0, 0x7f0)],
        ['bank 7F', t => t.fill(FAR, 0x7f0, 0x800)],
        ['low RAM', t => t.fill(FAR, 0, 2)],
    ])('SETTINGS-856: reads nothing once the table names other RAM: %s', async (_, move) => {
        const g = await reading();
        try {
            /* what stood at the old place is still readable: it is just not the RAM any more */
            expect(g.read()).toEqual(FAKE_WRAM_MARK);
            move(g.table);
            expect(g.read()).toBeNull();
        } finally {
            g.restore();
        }
    });

    it('SETTINGS-856: is gone after five seconds in a row unread, and not before', async () => {
        const g = await reading();
        try {
            const kept = g.table.slice();
            g.table.fill(0n);
            expect(g.read()).toBeNull();
            g.wait(4_999);
            expect(g.read()).toBeNull();
            expect(g.memory.isGone()).toBe(false);
            /* one good read starts the count again */
            g.table.set(kept);
            expect(g.read()).toEqual(FAKE_WRAM_MARK);
            g.table.fill(0n);
            g.wait(4_999);
            expect(g.read()).toBeNull();
            expect(g.memory.isGone()).toBe(false);
            g.wait(5_000);
            expect(g.memory.isGone()).toBe(true);
        } finally {
            g.restore();
        }
    });

    it('SETTINGS-856: an address outside RAM says nothing of whether it is gone', async () => {
        const g = await reading();
        try {
            expect(g.memory.read(0x7dffffn, 1)).toBeNull();
            g.wait(60_000);
            expect(g.memory.isGone()).toBe(false);
        } finally {
            g.restore();
        }
    });
});

describe('a region gone while the cartridge is searched for, on Linux', () => {
    it("WINMEM-17: is left out, by the process's list of mappings beside its memory file", async () => {
        const folder = fs.mkdtempSync(path.join(dir, 'proc-'));
        const bytes = fakeSnes9x(START);
        const end = START + BigInt(bytes.length);
        const file = fs.openSync(path.join(folder, 'mem'), 'w');
        fs.writeSync(file, bytes, 0, bytes.length, Number(START));
        fs.closeSync(file);
        fs.writeFileSync(
            path.join(folder, 'maps'),
            `${START.toString(16)}-${end.toString(16)} rw-p 0 00:00 0\n`,
        );
        const near = processOf(bytes);
        const freed = { start: end + 0x1000n, end: end + 0x1000n + 0x800000n };
        const mem: ProcessMemory = {
            regions: () => [...near.regions(), freed],
            read: (address, length) => near.read(address, length),
        };
        const searches = new MemorySearches();
        const memory = await vi.waitFor(() => {
            const m = snesMemoryOf(mem, romOf(), [], {
                memPath: path.join(folder, 'mem'),
                searches,
            });
            if (!m) throw new Error('still searching');
            return m;
        }, SEARCH_WAIT);
        expect(memory.wramBase).toBe(START + 4n);
    });
});

describe('a cartridge file', () => {
    it.each([{}, { hiRom: true }, { copierHeader: true }, { hiRom: true, copierHeader: true }])(
        'SETTINGS-854: is known by its header: %o',
        options => {
            const rom = readSnesRom(fakeSnesRom(options));
            expect(rom && snesBuildId(rom)).toBe('SNES-TEST-CARTRIDGE.1234.v1');
        },
    );

    it('SETTINGS-854: is none when the checksum and its complement disagree, or the file is short', () => {
        const rom = fakeSnesRom();
        expect(readSnesRom(rom.subarray(0, 0x7fd0))).toBeNull();
        rom[0x7fdc] = 0;
        expect(readSnesRom(rom)).toBeNull();
    });

    it("SETTINGS-854: has one sha1 with or without a copier's header", async () => {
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
