import { describe, expect, it } from 'vitest';
import type { ProcessMemory } from '../common/console-memory.js';
import { RAM_NOT_FOUND_MS } from '../common/ram-locator.js';
import { MemorySearches } from '../common/ram-search.js';
import {
    findGameCubeMem1,
    GAMECUBE_MEM1_ADDRESS,
    GAMECUBE_MEM1_BYTES,
    GameCubeMemory,
    gameCubeMemoryOf,
} from './gamecube-memory.js';
import { readGameCubeDisc } from './gamecube-disc.js';
import { dolphinShmPath, FakeDolphin, fakeGameCubeDisc } from './testing/gamecube-fakes.js';

const MEM_PATH = '/proc/4242/mem';
const head = fakeGameCubeDisc('TEST01', 2).subarray(0, 0x20);
const disc = readGameCubeDisc(head)!;

function attach(fake: ProcessMemory, searches = new MemorySearches()) {
    return gameCubeMemoryOf(fake, disc, ['retroarch', 'game.iso'], { memPath: MEM_PATH, searches });
}

describe('findGameCubeMem1', () => {
    it('SETTINGS-58: finds a view of MEM1 at file offset 0 of the Dolphin object, not the copy in the heap', () => {
        expect(findGameCubeMem1(new FakeDolphin({ mem1Head: head }))).toBe(0x7f00_1000_0000n);
    });

    it.each([
        ['32 MiB', 32 * 1024 * 1024],
        ['64.25 MiB', 0x4040000],
    ])('takes a %s view as well as a 24 MiB one', (_, viewBytes) => {
        expect(findGameCubeMem1(new FakeDolphin({ viewBytes }))).toBe(0x7f00_1000_0000n);
    });

    it.each([
        ['another program’s shared memory', '/dev/shm/u1000-Shm_389bc051'],
        ['a name that only starts like Dolphin’s', '/dev/shm/dolphin-emu.12.bak (deleted)'],
    ])('ignores %s', (_, path) => {
        expect(findGameCubeMem1(new FakeDolphin({ path }))).toBeNull();
    });

    it('ignores a view shorter than MEM1', () => {
        expect(
            findGameCubeMem1(new FakeDolphin({ viewBytes: GAMECUBE_MEM1_BYTES - 1 })),
        ).toBeNull();
    });

    it('accepts the object before it is unlinked', () => {
        const path = dolphinShmPath(4242).replace(' (deleted)', '');
        expect(findGameCubeMem1(new FakeDolphin({ path }))).toBe(0x7f00_1000_0000n);
    });

    it('SETTINGS-58: refuses two Dolphin objects, as it can’t tell which the game uses', () => {
        const fake = new FakeDolphin({ bases: [0x7f00_0000_0000n, 0x7e00_0000_0000n] });
        expect(() => findGameCubeMem1(fake)).toThrow(/the game's RAM is in 2 places/);
    });
});

describe('gameCubeMemoryOf', () => {
    it('SETTINGS-58: reads MEM1 by 0x80000000 address, big-endian, once it starts with the disc header', () => {
        const fake = new FakeDolphin({ mem1Head: head });
        fake.mem1.set([0x12, 0x34, 0x56, 0x78], 0x3000);
        fake.mem1.set([0xab, 0xcd], GAMECUBE_MEM1_BYTES - 2);
        const memory = attach(fake);
        expect(memory?.byteOrder).toBe('big');
        expect(memory?.buildId).toBe('TEST01.02');
        expect(memory?.read(0x80003000n, 4)?.readUInt32BE(0)).toBe(0x12345678);
        expect(memory?.read(0x817ffffen, 2)?.data).toEqual(Uint8Array.of(0xab, 0xcd));
    });

    it("waits (null) while MEM1's view can't be read, and reads nothing from it", () => {
        const fake = new FakeDolphin({ mem1Head: head });
        const unreadable: ProcessMemory = { regions: () => fake.regions(), read: () => null };
        expect(attach(unreadable)).toBeNull();
        const memory = new GameCubeMemory(unreadable, 0x7f00_1000_0000n, 'TEST01.02', []);
        expect(memory.read(GAMECUBE_MEM1_ADDRESS, 4)).toBeNull();
    });

    it('waits for Dolphin to map its memory when it loads the game', () => {
        const fake = new FakeDolphin({ mem1Head: head, mappedAtStart: false });
        expect(attach(fake)).not.toBeNull();
        expect(fake.refreshes).toBe(1);
    });

    it.each([
        ['before the game booted (zeros)', new Uint8Array(8)],
        ['with another revision', fakeGameCubeDisc('TEST01', 3).subarray(0, 8)],
        ['with another disc of the game', fakeGameCubeDisc('TEST01', 2, 1).subarray(0, 8)],
        ['with another game', fakeGameCubeDisc('TEST02', 2).subarray(0, 8)],
    ])('waits (null) while MEM1 starts other than the disc: %s', (_, mem1Head) => {
        expect(attach(new FakeDolphin({ mem1Head }))).toBeNull();
    });

    it.each([
        [
            'has no Dolphin memory',
            new FakeDolphin({ path: '/dev/shm/other' }),
            /no Dolphin memory object/,
        ],
        ['never boots the disc', new FakeDolphin(), /MEM1 doesn't start with the disc's header/],
    ])('says why, once the emulator %s for RAM_NOT_FOUND_MS', (_, fake, why) => {
        let now = 0;
        const searches = new MemorySearches(() => now);
        expect(attach(fake, searches)).toBeNull();
        now = RAM_NOT_FOUND_MS - 1;
        expect(attach(fake, searches)).toBeNull();
        now = RAM_NOT_FOUND_MS;
        expect(() => attach(fake, searches)).toThrow(why);
    });

    it('starts the clock again once found', () => {
        let now = 0;
        const searches = new MemorySearches(() => now);
        const fake = new FakeDolphin();
        expect(attach(fake, searches)).toBeNull();
        fake.mem1.set(head);
        now = RAM_NOT_FOUND_MS - 1;
        expect(attach(fake, searches)).not.toBeNull();
        fake.mem1.fill(0, 0, 8);
        now = RAM_NOT_FOUND_MS + 10;
        expect(attach(fake, searches)).toBeNull();
    });
});

describe('GameCubeMemory', () => {
    const memory = new GameCubeMemory(
        new FakeDolphin({ mem1Head: head }),
        0x7f00_1000_0000n,
        'TEST01.02',
        [],
    );

    it.each([
        ['below MEM1', GAMECUBE_MEM1_ADDRESS - 1n, 1],
        ['past its end', GAMECUBE_MEM1_ADDRESS + BigInt(GAMECUBE_MEM1_BYTES) - 1n, 2],
        ['in the uncached mirror', 0xc0000000n, 4],
        ['as a physical address', 0n, 4],
        ['of no bytes', GAMECUBE_MEM1_ADDRESS, 0],
        ['of an unsafe length', GAMECUBE_MEM1_ADDRESS, 2 ** 53],
    ])('refuses a read %s', (_, address, length) => {
        expect(memory.isValidRange(address, length)).toBe(false);
        expect(memory.read(address, length)).toBeNull();
    });

    it('reads MEM1 from its first byte to its last', () => {
        expect(memory.isValidRange(GAMECUBE_MEM1_ADDRESS, GAMECUBE_MEM1_BYTES)).toBe(true);
        expect(memory.read(GAMECUBE_MEM1_ADDRESS, 6)?.data).toEqual(head.subarray(0, 6));
    });
});
