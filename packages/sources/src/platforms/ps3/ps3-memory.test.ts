import { describe, expect, it } from 'vitest';
import type { MemoryRegion, ProcessMemory } from '../common/console-memory.js';
import { RAM_NOT_FOUND_MS } from '../common/ram-locator.js';
import { MemorySearches } from '../common/ram-search.js';
import {
    findPs3GuestBase,
    PS3_ELF_ADDRESS,
    PS3_ELF_HEADER,
    PS3_RESERVATION_BYTES,
    ps3MemoryOf,
} from './ps3-memory.js';
import { FakeRpcs3, fakePs3Elf } from './testing/ps3-fakes.js';

const GIB4 = PS3_RESERVATION_BYTES;
const MEM_PATH = '/proc/1234/mem';

/* `fake`, with more regions beside its own */
function withRegions(
    fake: ProcessMemory,
    extra: ReadonlyArray<MemoryRegion & { bytes: Uint8Array }>,
): ProcessMemory {
    return {
        regions: () => [...fake.regions(), ...extra],
        read: (address, length) => {
            const r = extra.find(e => address >= e.start && address + BigInt(length) <= e.end);
            if (!r) return fake.read(address, length);
            const at = Number(address - r.start);
            return r.bytes.slice(at, at + length);
        },
    };
}

describe('findPs3GuestBase', () => {
    it.each([
        ['at 0x3_0000_0000, its usual place', 0x3_0000_0000n],
        ['stepped up past a taken one', 0x7_0000_0000n],
        ['at the lowest step', 0n],
    ])('finds the writable view of a reservation %s', (_, base) => {
        expect(findPs3GuestBase(new FakeRpcs3({ bases: [base] }))).toBe(base + GIB4);
    });

    it.each([0, 0x2c40, 0x10000, 0x13a000])(
        'finds it with the executable %i bytes into its mapping',
        lead => {
            expect(findPs3GuestBase(new FakeRpcs3({ lead }))).toBe(0x4_0000_0000n);
        },
    );

    it("finds it when the first view's page is unreadable", () => {
        const fake = new FakeRpcs3({ firstViewReadable: false });
        expect(findPs3GuestBase(fake)).toBe(0x4_0000_0000n);
    });

    it('waits (null) while no executable is loaded', () => {
        const empty: ProcessMemory = { regions: () => [], read: () => null };
        expect(findPs3GuestBase(empty)).toBeNull();
        /* a reservation whose 0x10000 holds something else */
        const fake = new FakeRpcs3();
        expect(
            findPs3GuestBase({
                regions: () => fake.regions(),
                read: (a, n) =>
                    a % GIB4 === PS3_ELF_ADDRESS ? new Uint8Array(n) : fake.read(a, n),
            }),
        ).toBeNull();
    });

    it('ignores a copy of the header outside shared memory, or off a 4 GiB step', () => {
        const header = fakePs3Elf();
        const mem = withRegions(new FakeRpcs3(), [
            /* RPCS3's heap, private memory, where a 4 GiB step would put it */
            { start: 0x9_0000_0000n, end: 0x9_0002_0000n, bytes: concatAt(header, 0x10000) },
            /* shared memory, off the step */
            {
                start: 0xb_0000_1000n,
                end: 0xb_0002_1000n,
                shared: { id: '0:5', fileOffset: 0n },
                bytes: concatAt(header, 0x10000),
            },
        ]);
        expect(findPs3GuestBase(mem)).toBe(0x4_0000_0000n);
    });

    it('SETTINGS-55: refuses two reservations, as it can’t tell which the game uses', () => {
        const fake = new FakeRpcs3({ bases: [0x3_0000_0000n, 0x9_0000_0000n] });
        expect(() => findPs3GuestBase(fake)).toThrow(
            "the game's RAM is in 2 places (the PS3's executable header at 0x400010000, 0xa00010000)",
        );
    });

    it('refuses a pair 4 GiB apart that are not one memory', () => {
        const fake = new FakeRpcs3({ firstViewBacking: 'other' });
        expect(() => findPs3GuestBase(fake)).toThrow(/4 GiB apart, isn't one memory/);
    });
});

/* the bytes of `header` at `at` in an otherwise empty block */
function concatAt(header: Uint8Array, at: number): Uint8Array {
    const out = new Uint8Array(at + header.length);
    out.set(header, at);
    return out;
}

describe('ps3MemoryOf', () => {
    const attach = (mem: ProcessMemory, searches = new MemorySearches()) =>
        ps3MemoryOf(mem, 'TEST00001.01.02', ['rpcs3', '--no-gui'], {
            memPath: MEM_PATH,
            searches,
        });

    it('SETTINGS-55: reads 32-bit guest addresses through the writable view, big-endian', () => {
        const memory = attach(new FakeRpcs3());
        expect(memory?.byteOrder).toBe('big');
        expect(memory?.buildId).toBe('TEST00001.01.02');
        expect(memory?.commandLine).toEqual(['rpcs3', '--no-gui']);
        expect(memory?.guestBase).toBe(0x4_0000_0000n);
        expect(memory?.read(PS3_ELF_ADDRESS, 8)?.data).toEqual(PS3_ELF_HEADER);
        /* the ELF's machine field, PowerPC 64, as a big-endian value */
        expect(memory?.read(PS3_ELF_ADDRESS + 18n, 2)?.readUInt16BE(0)).toBe(0x15);
    });

    it.each([
        ['below the guest', -1n, 4],
        ['past its 4 GiB', 0xffff_fffen, 4],
        ['at the 4 GiB mark', 0x1_0000_0000n, 1],
        ['of no bytes', 0x10000n, 0],
        ['of a negative length', 0x10000n, -4],
        ['of a length that is not a whole number', 0x10000n, 1.5],
    ])('refuses a read %s', (_, address, length) => {
        /* the process answers any read the fake doesn't: only the address check refuses it */
        const anything: ProcessMemory = { regions: () => [], read: () => new Uint8Array(4) };
        const memory = attach(withMirror(new FakeRpcs3(), anything));
        expect(memory?.isValidRange(address, length)).toBe(false);
        expect(memory?.read(address, length)).toBeNull();
    });

    it('reads the last byte of the guest, and none where the guest has nothing', () => {
        const fake = new FakeRpcs3();
        fake.allocate(0xffff_f000n, new Uint8Array(0x1000).fill(0xab));
        fake.refreshMappings();
        const memory = attach(fake);
        expect(memory?.read(0xffff_ffffn, 1)?.data).toEqual(Uint8Array.of(0xab));
        expect(memory?.isValidRange(0xffff_ffffn, 1)).toBe(true);
        expect(memory?.read(0x2000_0000n, 4)).toBeNull();
    });

    it('sees memory the game allocates after the attach once asked to refresh', () => {
        const fake = new FakeRpcs3();
        const memory = attach(fake);
        fake.allocate(0x3000_0000n, Uint8Array.of(1, 2, 3, 4));
        expect(memory?.read(0x3000_0000n, 4)).toBeNull();
        memory?.refreshMappings();
        expect(memory?.read(0x3000_0000n, 4)?.data).toEqual(Uint8Array.of(1, 2, 3, 4));
    });

    it('reads the mappings afresh before looking for the guest', () => {
        const fake = new FakeRpcs3();
        attach(fake);
        expect(fake.refreshes).toBe(1);
    });

    it('waits while the game is not loaded, then says so after RAM_NOT_FOUND_MS', () => {
        const empty: ProcessMemory = { regions: () => [], read: () => null };
        let now = 0;
        const searches = new MemorySearches(() => now);
        expect(attach(empty, searches)).toBeNull();
        now = RAM_NOT_FOUND_MS - 1;
        expect(attach(empty, searches)).toBeNull();
        now = RAM_NOT_FOUND_MS;
        expect(() => attach(empty, searches)).toThrow(
            /^TEST00001.01.02 is running, but its code wasn't found in the emulator's memory after 60 s/,
        );
    });

    it('starts its wait again once the game was found', () => {
        const fake = new FakeRpcs3();
        const empty: ProcessMemory = { regions: () => [], read: () => null };
        let now = 0;
        const searches = new MemorySearches(() => now);
        expect(attach(empty, searches)).toBeNull();
        now = RAM_NOT_FOUND_MS - 1;
        expect(attach(fake, searches)).not.toBeNull();
        now = RAM_NOT_FOUND_MS + 10;
        expect(attach(empty, searches)).toBeNull();
    });
});

/* the guest as `fake` maps it, read through `mem` past it */
function withMirror(fake: FakeRpcs3, mem: ProcessMemory): ProcessMemory {
    return {
        regions: () => fake.regions(),
        read: (address, length) => fake.read(address, length) ?? mem.read(address, length),
    };
}
