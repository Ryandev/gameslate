import { afterEach, describe, expect, it } from 'vitest';
import { GdbClient } from './psx-gdb.js';
import { NetcmdTry } from '../common/netcmd-link.js';
import type { OpenTry } from '../common/netcmd-memory.js';
import { FakeDuckStation } from './testing/fake-duckstation.js';
import { FakeRetroArch, type FakeRetroArchOptions } from '../common/testing/fake-retroarch.js';
import { PSX_EXE_HEADER_BYTES, PSX_RAM_BYTES, psxBuildId, readPsxDisc } from './psx-disc.js';
import { psxGdbMemory, psxNetcmdMemory } from './psx-netcmd.js';
import { psxRamOffset } from './psx.js';
import { fakePsxImage, sliceReaderOf } from './testing/psx-fakes.js';

const fakes: Array<FakeRetroArch | FakeDuckStation> = [];
const clients: GdbClient[] = [];
afterEach(async () => {
    for (const c of clients.splice(0)) c.close();
    for (const f of fakes.splice(0)) await f.stop();
});

const LOAD = 0x80010000;
const { image, exe } = fakePsxImage({ loadAddress: LOAD });
const disc = readPsxDisc(sliceReaderOf(image));

/* the console's RAM with the disc's boot code where the BIOS loads it */
function ramRunning(): Uint8Array {
    const ram = new Uint8Array(PSX_RAM_BYTES);
    ram.set(exe.subarray(PSX_EXE_HEADER_BYTES, PSX_EXE_HEADER_BYTES + 64), LOAD & 0x1fffffff);
    return ram;
}

async function retroArch(ram: Uint8Array, opts?: FakeRetroArchOptions): Promise<OpenTry> {
    const fake = await FakeRetroArch.start(ram, opts);
    fakes.push(fake);
    return () => NetcmdTry.open(fake.port, 300);
}

describe('PlayStation addresses', () => {
    it('NETCMD-08: KSEG0 and KSEG1 addresses mask into the 2 MB of RAM; others read nothing', () => {
        expect(psxRamOffset(0x8003c998n, 4)).toBe(0x3c998);
        expect(psxRamOffset(0xa003c998n, 4)).toBe(0x3c998);
        expect(psxRamOffset(0xffffffff8003c998n, 4)).toBe(0x3c998);
        expect(psxRamOffset(0x801ffffcn, 4)).toBe(0x1ffffc);
        expect(psxRamOffset(0x801ffffcn, 5)).toBeNull();
        expect(psxRamOffset(0x0003c998n, 4)).toBeNull();
        expect(psxRamOffset(0x1f800000n, 4)).toBeNull();
    });
});

describe('the PlayStation over network commands', () => {
    it("NETCMD-10: reads a game only once RAM holds its disc's code", async () => {
        if (!disc) throw new Error('the fake disc did not read');
        expect(
            await psxNetcmdMemory(await retroArch(new Uint8Array(PSX_RAM_BYTES)), disc),
        ).toBeNull();
        const memory = await psxNetcmdMemory(await retroArch(ramRunning()), disc);
        expect(memory?.buildId).toBe(psxBuildId(disc));
        memory?.close();
    });

    it("NETCMD-09: a core with no map is read through READ_CORE_RAM, past the kernel's seam", async () => {
        if (!disc) throw new Error('the fake disc did not read');
        const ram = ramRunning();
        /* the two bytes below the seam; the two above it are the boot code's first */
        ram.set([1, 2], 0xfffe);
        const open = await retroArch(ram, { memoryBase: null, coreRam: true });
        const memory = await psxNetcmdMemory(open, disc);
        if (!memory) throw new Error('not attached');
        const read = await memory.sample(() => {
            const bytes = memory.read(0x8000fffen, 4);
            return bytes ? ({ locationId: [...bytes.data].join(',') } as never) : null;
        });
        expect(read).toEqual({ locationId: [1, 2, ram[0x10000], ram[0x10001]].join(',') });
        memory.close();
    });

    it('NETCMD-09: a core giving no RAM is said to the player', async () => {
        if (!disc) throw new Error('the fake disc did not read');
        const open = await retroArch(ramRunning(), { memoryBase: null, coreRam: false });
        await expect(psxNetcmdMemory(open, disc)).rejects.toThrow(
            "RetroArch's core gives GameSlate no PlayStation RAM",
        );
    });
});

async function duckStation(ram: Uint8Array): Promise<{ open: OpenTry; fake: FakeDuckStation }> {
    const fake = await FakeDuckStation.start(ram);
    fakes.push(fake);
    const client = new GdbClient(fake.port);
    clients.push(client);
    return { open: () => client.open(), fake };
}

describe('the PlayStation in DuckStation', () => {
    it("DUCK-08: reads a game only once RAM holds its disc's code, by its KSEG0 address", async () => {
        if (!disc) throw new Error('the fake disc did not read');
        const idle = await duckStation(new Uint8Array(PSX_RAM_BYTES));
        expect(await psxGdbMemory(idle.open, disc)).toBeNull();
        const ram = ramRunning();
        ram.set([9, 8, 7, 6], 0x3c998);
        const { open, fake } = await duckStation(ram);
        const memory = await psxGdbMemory(open, disc);
        if (!memory) throw new Error('not attached');
        expect(memory.buildId).toBe(psxBuildId(disc));
        const read = await memory.sample(() => {
            const bytes = memory.read(0xa003c998n, 4);
            return bytes ? ({ locationId: [...bytes.data].join(',') } as never) : null;
        });
        expect(read).toEqual({ locationId: '9,8,7,6' });
        expect(fake.received.filter(p => p.startsWith('m')).every(p => p.startsWith('m80'))).toBe(
            true,
        );
        /* DuckStation running another game: its code gone from RAM */
        ram.fill(0, LOAD & 0x1fffffff, (LOAD & 0x1fffffff) + 64);
        await expect(memory.sample(() => null)).rejects.toThrow(
            "DuckStation no longer holds the game's code in RAM",
        );
        memory.close();
    });
});
