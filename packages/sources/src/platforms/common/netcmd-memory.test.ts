import type { GameState } from '@gameslate/sdk';
import type { GameMemory, GamePlugin } from '@gameslate/sdk/plugin';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NetcmdTry, NETCMD_READ_MAX_BYTES, type NetcmdRam } from './netcmd-link.js';
import {
    findHeldMark,
    findNetcmdRam,
    NETCMD_ROUNDS,
    NETCMD_SAMPLE_BUDGET_MS,
    NetcmdConsoleMemory,
    NetcmdGameGoneError,
    openNetcmdSession,
    type NetcmdConsole,
    type OpenTry,
} from './netcmd-memory.js';
import { mergeRanges, READ_SET_POLLS, type RamMark } from './netcmd-snapshot.js';
import { FakeRetroArch, type FakeRetroArchOptions } from './testing/fake-retroarch.js';

const RAM_BYTES = 0x200000;
const MEMORY: NetcmdRam = { command: 'READ_CORE_MEMORY', base: 0, bytes: RAM_BYTES };
/* a made-up console: addresses are RAM offsets plus 0x1000_0000 */
const GUEST = 0x10000000n;
const CONSOLE: NetcmdConsole = {
    label: 'Test console',
    via: "RetroArch's core",
    rams: [MEMORY, { command: 'READ_CORE_RAM', base: 0, bytes: RAM_BYTES, seams: [0x10000] }],
    byteOrder: 'little',
    ramOffset: (address, length) => {
        const offset = Number(address - GUEST);
        return offset >= 0 && offset + length <= RAM_BYTES ? offset : null;
    },
};
const COUNTER = 0x3c998;
const POINTER = 0x80;
const MARK: RamMark = { offset: 0x10000, bytes: Uint8Array.from({ length: 64 }, (_, i) => i + 1) };

const fakes: FakeRetroArch[] = [];
const memories: NetcmdConsoleMemory[] = [];
afterEach(async () => {
    for (const m of memories.splice(0)) m.close();
    for (const f of fakes.splice(0)) await f.stop();
});

/* RAM holding the mark, a frame counter, and a pointer to a name */
function gameRam(): Uint8Array {
    const ram = new Uint8Array(RAM_BYTES);
    ram.set(MARK.bytes, MARK.offset);
    new DataView(ram.buffer).setUint32(COUNTER, 100, true);
    new DataView(ram.buffer).setUint32(POINTER, 0x150000, true);
    ram.set(new TextEncoder().encode('ALUCARD'), 0x150000);
    return ram;
}

async function started(ram: Uint8Array, opts: FakeRetroArchOptions = {}) {
    const fake = await FakeRetroArch.start(ram, opts);
    fakes.push(fake);
    const open: OpenTry = () => NetcmdTry.open(fake.port, 300);
    return { fake, open };
}

/* a clock at a tenth of real speed: ten seconds of room for a sample on a loaded machine. Not
 * a budget: the budget's own tests run on a clock they move ("stops at its budget") */
const roomyClock = () => performance.now() / 10;

function memoryOn(
    open: OpenTry,
    now: (() => number) | 'default' = roomyClock,
): NetcmdConsoleMemory {
    const m = new NetcmdConsoleMemory({
        open,
        ram: MEMORY,
        console: CONSOLE,
        buildId: 'TEST.1',
        mark: MARK,
        ...(now === 'default' ? {} : { now }),
    });
    memories.push(m);
    return m;
}

/* A plugin's poll, as a pack writes it: the frame counter first (seqlockSample), then a pointer,
 * then what it points at. */
function readName(memory: GameMemory): GameState | null {
    const counter = memory.read(GUEST + BigInt(COUNTER), 4);
    const pointer = memory.read(GUEST + BigInt(POINTER), 4);
    if (!counter || !pointer) return null;
    const name = memory.read(GUEST + BigInt(pointer.readUInt32LE(0)), 7);
    if (!name) return null;
    const locationId = name.toString('latin1');
    return { locationId } as GameState;
}

describe('a sample', () => {
    it('NETCMD-07: the plugin reads synchronously from a copy; a chain of reads is followed within one sample', async () => {
        const { open } = await started(gameRam());
        const memory = memoryOn(open);
        const state = await memory.sample(() => readName(memory));
        expect(state?.locationId).toBe('ALUCARD');
    });

    it('NETCMD-07: a read the copy lacks returns nothing, and that poll is thrown away', async () => {
        const { open } = await started(gameRam());
        const memory = memoryOn(open);
        const seen: Array<string | null> = [];
        const state = await memory.sample(() => {
            const s = readName(memory);
            seen.push(s?.locationId ?? null);
            return s ?? ({ locationId: 'made up' } as GameState);
        });
        /* the polls that missed returned a made-up state, never kept */
        expect(seen.slice(0, -1).every(s => s === null)).toBe(true);
        expect(state?.locationId).toBe('ALUCARD');
    });

    it('NETCMD-07: each round fetches the whole read set again, in one burst', async () => {
        const { fake, open } = await started(gameRam());
        const memory = memoryOn(open);
        await memory.sample(() => readName(memory));
        const before = fake.received.length;
        await memory.sample(() => readName(memory));
        /* bracket, mark, counter+pointer ranges, the name, bracket: one burst */
        const burst = fake.received.slice(before);
        expect(burst[0]).toBe(`READ_CORE_MEMORY ${COUNTER.toString(16)} 4`);
        expect(burst[burst.length - 1]).toBe(burst[0]);
        expect(burst).toContain('READ_CORE_MEMORY 150000 7');
    });

    it('NETCMD-07: gives up after its rounds when a read is never held', async () => {
        const { open } = await started(gameRam());
        const memory = memoryOn(open);
        let polls = 0;
        const state = await memory.sample(() => {
            polls++;
            /* a new place every poll: never in the copy */
            memory.read(GUEST + BigInt(polls * 0x1000), 4);
            return { locationId: 'x' } as GameState;
        });
        expect(state).toBeNull();
        expect(polls).toBe(NETCMD_ROUNDS);
    });

    it('NETCMD-07: a read leaves the fetched set once the plugin has not made it for 25 polls', async () => {
        const { fake, open } = await started(gameRam());
        const memory = memoryOn(open);
        await memory.sample(() => {
            memory.read(GUEST + 0x40000n, 4);
            return readName(memory);
        });
        for (let i = 0; i < READ_SET_POLLS; i++) await memory.sample(() => readName(memory));
        const before = fake.received.length;
        await memory.sample(() => readName(memory));
        expect(fake.received.slice(before)).not.toContain('READ_CORE_MEMORY 40000 4');
    });

    it('NETCMD-06: a copy whose bracket moved during the burst is read again', async () => {
        const ram = gameRam();
        const { fake, open } = await started(ram);
        const memory = memoryOn(open);
        await memory.sample(() => readName(memory));
        const torn = fake.received.length;
        fake.beforeRead = index => {
            if (index === torn + 1) {
                new DataView(ram.buffer).setUint32(COUNTER, 101, true);
                ram.set(new TextEncoder().encode('DRACULA'), 0x150000);
            }
        };
        const state = await memory.sample(() => readName(memory));
        /* the torn copy (counter 100 then 101) was dropped; the next is one frame's */
        expect(state?.locationId).toBe('DRACULA');
        const brackets = fake.received
            .slice(torn)
            .filter(d => d === `READ_CORE_MEMORY ${COUNTER.toString(16)} 4`);
        /* two bursts, each: the bracket, the counter's own range, the bracket again */
        expect(brackets.length).toBe(6);
    });

    it('NETCMD-06: each try has its own socket, opened before the last one closes', async () => {
        const { fake, open } = await started(gameRam());
        const memory = memoryOn(open);
        await memory.sample(() => readName(memory));
        await memory.sample(() => readName(memory));
        const ports = new Set(fake.senders.map(s => s.port));
        expect(ports.size).toBeGreaterThanOrEqual(3);
    });

    it('NETCMD-05: a lost reply sends the whole burst again, on a new socket', async () => {
        const { fake, open } = await started(gameRam());
        const memory = memoryOn(open);
        await memory.sample(() => readName(memory));
        fake.faults.push('drop');
        const before = fake.received.length;
        const state = await memory.sample(() => readName(memory));
        expect(state?.locationId).toBe('ALUCARD');
        const again = fake.received.slice(before);
        expect(again.filter(d => d === 'READ_CORE_MEMORY 150000 7').length).toBe(2);
    });

    it('NETCMD-10: RAM that stops holding the mark ends the sample: the game is gone', async () => {
        const ram = gameRam();
        const { open } = await started(ram);
        const memory = memoryOn(open);
        await memory.sample(() => readName(memory));
        ram.fill(0, MARK.offset, MARK.offset + 4);
        await expect(memory.sample(() => readName(memory))).rejects.toBeInstanceOf(
            NetcmdGameGoneError,
        );
    });

    it('stops at its budget, on the clock it was given', async () => {
        const { open } = await started(gameRam());
        let clock = 0;
        const memory = memoryOn(open, () => clock);
        let polls = 0;
        const state = await memory.sample(() => {
            polls++;
            clock += NETCMD_SAMPLE_BUDGET_MS;
            memory.read(GUEST + BigInt(polls * 0x1000), 4);
            return null;
        });
        expect(state).toBeNull();
        expect(polls).toBe(1);
    });

    /* NETCMD-07 failed twice in loaded full checks (2026-12-16, 17), the sample null after
     * 63 ms: its budget was kept by Date.now, and WSL steps the wall clock about 3.6 s every
     * 36 s. The monotonic clock here moves a millisecond a reading, the wall clock 10 s. */
    it('keeps its budget on a clock the wall clock stepping does not move', async () => {
        const { open } = await started(gameRam());
        const memory = memoryOn(open, 'default');
        let wall = Date.now();
        let monotonic = 0;
        const steps = vi.spyOn(Date, 'now').mockImplementation(() => (wall += 10_000));
        const ticks = vi.spyOn(performance, 'now').mockImplementation(() => ++monotonic);
        try {
            const state = await memory.sample(() => readName(memory));
            expect(state?.locationId).toBe('ALUCARD');
            /* the budget was kept by the monotonic clock */
            expect(monotonic).toBeGreaterThan(0);
        } finally {
            steps.mockRestore();
            ticks.mockRestore();
        }
    });

    it('a session polls through the copy', async () => {
        const { open } = await started(gameRam());
        const memory = memoryOn(open);
        const plugin = {
            createSession: (m: GameMemory) => ({ poll: () => readName(m), close: () => {} }),
        } as unknown as GamePlugin;
        const session = openNetcmdSession(plugin, memory);
        expect((await session?.poll())?.locationId).toBe('ALUCARD');
        session?.close();
    });
});

describe('where RAM answers', () => {
    it('NETCMD-09: READ_CORE_MEMORY when the core maps RAM', async () => {
        const { open } = await started(gameRam());
        expect((await findNetcmdRam(open, CONSOLE)).command).toBe('READ_CORE_MEMORY');
    });

    it('NETCMD-09: READ_CORE_RAM when the core has no map', async () => {
        const { open } = await started(gameRam(), { memoryBase: null, coreRam: true });
        expect((await findNetcmdRam(open, CONSOLE)).command).toBe('READ_CORE_RAM');
    });

    it('NETCMD-09: a core that answers neither is said, naming the console', async () => {
        const { open } = await started(gameRam(), { memoryBase: null, coreRam: false });
        await expect(findNetcmdRam(open, CONSOLE)).rejects.toThrow(
            "RetroArch's core gives GameSlate no Test console RAM",
        );
    });

    it("NETCMD-09: a core whose READ_CORE_RAM region is smaller than the console's RAM isn't read", async () => {
        const { open } = await started(gameRam(), {
            memoryBase: null,
            coreRam: true,
            coreRamBytes: 0x100000,
        });
        await expect(findNetcmdRam(open, CONSOLE)).rejects.toThrow(/no Test console RAM/);
    });

    it('NETCMD-10: finds the mark RAM holds, and none in RAM without the game', async () => {
        const { open } = await started(gameRam());
        const other: RamMark = { offset: 0x20000, bytes: new Uint8Array(64).fill(9) };
        expect(await findHeldMark(open, MEMORY, [other, MARK])).toBe(MARK);
        const empty = await started(new Uint8Array(RAM_BYTES));
        expect(await findHeldMark(empty.open, MEMORY, [other, MARK])).toBeUndefined();
    });
});

describe('mergeRanges', () => {
    it('joins reads within 64 bytes, cuts at 16 KB and at seams, and keeps to their ends', () => {
        expect(
            mergeRanges([
                { offset: 60, length: 4 },
                { offset: 120, length: 4 },
                { offset: 0, length: 4 },
                { offset: 168, length: 4 },
                { offset: 300, length: 4 },
            ]),
        ).toEqual([
            { offset: 0, length: 172 },
            { offset: 300, length: 4 },
        ]);
        expect(mergeRanges([{ offset: 0, length: NETCMD_READ_MAX_BYTES + 10 }])).toEqual([
            { offset: 0, length: NETCMD_READ_MAX_BYTES },
            { offset: NETCMD_READ_MAX_BYTES, length: 10 },
        ]);
        expect(mergeRanges([{ offset: 0xfff0, length: 0x20 }], [0x10000])).toEqual([
            { offset: 0xfff0, length: 0x10 },
            { offset: 0x10000, length: 0x10 },
        ]);
        expect(mergeRanges([{ offset: RAM_BYTES - 4, length: 4 }])).toEqual([
            { offset: RAM_BYTES - 4, length: 4 },
        ]);
    });
});
