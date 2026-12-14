import { describe, expect, it } from 'vitest';
import type { ProcessMemory } from '../common/console-memory.js';
import { RAM_NOT_FOUND_MS } from '../common/ram-locator.js';
import { MemorySearches } from '../common/ram-search.js';
import { readIpBin } from './dreamcast-disc.js';
import {
    DREAMCAST_RAM_ADDRESS,
    DREAMCAST_RAM_BYTES,
    DreamcastMemory,
    dreamcastMemoryOf,
    findDreamcastRam,
} from './dreamcast-memory.js';
import { FakeFlycast, FLYCAST_SHM_PATH, fakeIpBin } from './testing/dreamcast-fakes.js';

const MEM_PATH = '/proc/4242/mem';
const ipBin = fakeIpBin();
const disc = readIpBin(ipBin)!;
/* where FakeFlycast maps its first view of RAM */
const RAM_VIEW = 0x7f00_0c00_0000n;

function attach(fake: ProcessMemory, searches = new MemorySearches()) {
    return dreamcastMemoryOf(fake, disc, ['retroarch', 'game.gdi'], {
        memPath: MEM_PATH,
        searches,
    });
}

describe('findDreamcastRam', () => {
    it("SETTINGS-60: finds a view of RAM at file offset 0 of Flycast's object, not VRAM or the copy in the heap", () => {
        expect(findDreamcastRam(new FakeFlycast({ ipBin }))).toBe(RAM_VIEW);
    });

    it('takes a view longer than RAM (the whole object) as well', () => {
        expect(findDreamcastRam(new FakeFlycast({ viewBytes: 0x2000000 }))).toBe(RAM_VIEW);
    });

    it.each([
        ['another program’s shared memory', '/dev/shm/u1000-Shm_389bc051'],
        ['a name that only starts like Flycast’s', '/dev/shm/dcnzorz_mem.bak (deleted)'],
    ])('ignores %s', (_, path) => {
        expect(findDreamcastRam(new FakeFlycast({ path }))).toBeNull();
    });

    it("ignores a view of the object from another offset (VRAM's), however long", () => {
        const fake = new FakeFlycast();
        const vram = {
            start: 0x1000_0000n,
            end: 0x1000_0000n + BigInt(DREAMCAST_RAM_BYTES),
            shared: { id: '00:1b:200', fileOffset: 0x1000000n, path: FLYCAST_SHM_PATH },
        };
        const mem: ProcessMemory = { regions: () => [vram, ...fake.regions()], read: () => null };
        expect(findDreamcastRam(mem)).toBe(RAM_VIEW);
    });

    it('ignores a view shorter than RAM', () => {
        expect(
            findDreamcastRam(new FakeFlycast({ viewBytes: DREAMCAST_RAM_BYTES - 1 })),
        ).toBeNull();
    });

    it('accepts the object before it is unlinked', () => {
        const path = FLYCAST_SHM_PATH.replace(' (deleted)', '');
        expect(findDreamcastRam(new FakeFlycast({ path }))).toBe(RAM_VIEW);
    });

    it('SETTINGS-60: refuses two Flycast objects, as their fixed name can’t tell them apart', () => {
        const fake = new FakeFlycast({ bases: [0x7f00_0000_0000n, 0x7e00_0000_0000n] });
        expect(() => findDreamcastRam(fake)).toThrow(/the game's RAM is in 2 places/);
    });
});

describe('dreamcastMemoryOf', () => {
    it('SETTINGS-60: reads RAM by 0x8C000000 address, little-endian, once it holds the disc’s IP.BIN', () => {
        const fake = new FakeFlycast({ ipBin });
        fake.ram.set([0x78, 0x56, 0x34, 0x12], 0x10000);
        fake.ram.set([0xab, 0xcd], DREAMCAST_RAM_BYTES - 2);
        const memory = attach(fake);
        expect(memory?.byteOrder).toBe('little');
        expect(memory?.buildId).toBe('T-00001.V1.002');
        expect(memory?.read(0x8c010000n, 4)?.readUInt32LE(0)).toBe(0x12345678);
        expect(memory?.read(0x8cfffffen, 2)?.data).toEqual(Uint8Array.of(0xab, 0xcd));
    });

    it("waits (null) while RAM's view can't be read, and reads nothing from it", () => {
        const fake = new FakeFlycast({ ipBin });
        const unreadable: ProcessMemory = { regions: () => fake.regions(), read: () => null };
        expect(attach(unreadable)).toBeNull();
        const memory = new DreamcastMemory(unreadable, RAM_VIEW, 'T-00001.V1.002', []);
        expect(memory.read(DREAMCAST_RAM_ADDRESS, 4)).toBeNull();
    });

    it('waits for Flycast to map its memory when it loads the game', () => {
        const fake = new FakeFlycast({ ipBin, mappedAtStart: false });
        expect(attach(fake)).not.toBeNull();
        expect(fake.refreshes).toBe(1);
    });

    it.each([
        ['before the game booted (zeros)', undefined],
        ['with another version', fakeIpBin({ version: 'V1.003' })],
        ['with another disc of the game', fakeIpBin({ device: '0000 GD-ROM2/2' })],
        ['with another game', fakeIpBin({ product: 'T-00002' })],
    ])('waits (null) while RAM holds no IP.BIN of the disc: %s', (_, other) => {
        expect(attach(new FakeFlycast(other ? { ipBin: other } : {}))).toBeNull();
    });

    it.each([
        [
            'has no Flycast memory',
            new FakeFlycast({ path: '/dev/shm/other' }),
            /no Flycast memory object/,
        ],
        ['never boots the disc', new FakeFlycast(), /doesn't hold the disc's IP.BIN at 0x8c008000/],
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
        const fake = new FakeFlycast();
        expect(attach(fake, searches)).toBeNull();
        fake.ram.set(ipBin, 0x8000);
        now = RAM_NOT_FOUND_MS - 1;
        expect(attach(fake, searches)).not.toBeNull();
        fake.ram.fill(0, 0x8000, 0x8010);
        now = RAM_NOT_FOUND_MS + 10;
        expect(attach(fake, searches)).toBeNull();
    });
});

describe('DreamcastMemory', () => {
    const memory = new DreamcastMemory(new FakeFlycast({ ipBin }), RAM_VIEW, 'T-00001.V1.002', []);

    it.each([
        ['below RAM', DREAMCAST_RAM_ADDRESS - 1n, 1],
        ['past its end', DREAMCAST_RAM_ADDRESS + BigInt(DREAMCAST_RAM_BYTES) - 1n, 2],
        ['in the uncached mirror', 0xac000000n, 4],
        ['as a physical address', 0x0c000000n, 4],
        ['of no bytes', DREAMCAST_RAM_ADDRESS, 0],
        ['of an unsafe length', DREAMCAST_RAM_ADDRESS, 2 ** 53],
    ])('refuses a read %s', (_, address, length) => {
        expect(memory.isValidRange(address, length)).toBe(false);
        expect(memory.read(address, length)).toBeNull();
    });

    it('reads RAM from its first byte to its last', () => {
        expect(memory.isValidRange(DREAMCAST_RAM_ADDRESS, DREAMCAST_RAM_BYTES)).toBe(true);
        expect(memory.read(0x8c008000n, 15)?.data).toEqual(ipBin.subarray(0, 15));
    });
});
