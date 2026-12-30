import { fakePeImage } from '../../testing/fake-pe.js';
import fs from 'node:fs';
import path from 'node:path';
import { guardNotNull } from '@mabelguide/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readElfBuildId } from '../../elf.js';
import {
    LinuxProcMemoryReader,
    parseProcMaps,
    readableRegionsOf,
    sharedReadableRegionsOf,
} from './proc-memory.js';

/* lines from RetroArch's maps on the gaming PC, 2026-12-05, running Mario Tennis */
const MAPS = `
7e8673000000-7e8673800000 rw-s 1a2b3000 00:06 1234 /dev/dri/renderD128
7e868cffb000-7e868d7fb000 rw-p 00000000 00:00 0
7e8674000000-7e8678000000 rw-s 00000000 00:01 77 /memfd:pulseaudio (deleted)
7e8739d5a000-7e873ad5b000 rw-s 00000000 00:19 88 /dev/shm/u1000-Shm_389bc051
7e8700000000-7e8700100000 rw-s 00000000 00:06 99 /dev/nvidia0
7e86ee001000-7e872e000000 ---p 00000000 00:00 0
`;

/* a PlayStation core's RAM mirror mapped from 2 MB into its memfd (a made-up line in the kernel's format) */
const MIRROR = '7e8740000000-7e8740200000 rw-s 00200000 00:01 1025 /memfd:lightrec_memfd (deleted)';

describe('readableRegionsOf', () => {
    it("offers readable memory but not a GPU device's buffers, which fail a read with EIO", () => {
        expect(readableRegionsOf(parseProcMaps(MAPS))).toEqual([
            { start: 0x7e868cffb000n, end: 0x7e868d7fb000n },
            { start: 0x7e8674000000n, end: 0x7e8678000000n },
            /* shared memory files can hold an emulator's RAM: kept */
            { start: 0x7e8739d5a000n, end: 0x7e873ad5b000n },
        ]);
    });
});

describe('sharedReadableRegionsOf', () => {
    it("names each rw-s file mapping's dev:inode, hex offset and file; private and GPU mappings have none", () => {
        expect(sharedReadableRegionsOf(parseProcMaps(`${MAPS}${MIRROR}\n`))).toEqual([
            { start: 0x7e868cffb000n, end: 0x7e868d7fb000n, privateAnonymous: true },
            {
                start: 0x7e8674000000n,
                end: 0x7e8678000000n,
                shared: { id: '00:01:77', fileOffset: 0n, path: '/memfd:pulseaudio (deleted)' },
            },
            {
                start: 0x7e8739d5a000n,
                end: 0x7e873ad5b000n,
                shared: { id: '00:19:88', fileOffset: 0n, path: '/dev/shm/u1000-Shm_389bc051' },
            },
            {
                start: 0x7e8740000000n,
                end: 0x7e8740200000n,
                shared: {
                    id: '00:01:1025',
                    fileOffset: 0x200000n,
                    path: '/memfd:lightrec_memfd (deleted)',
                },
            },
        ]);
    });

    it('WINMEM-15: marks only a private mapping with no file or name as private anonymous', () => {
        const regions = sharedReadableRegionsOf(
            parseProcMaps(
                [
                    '1000-2000 rw-p 00000000 00:00 0',
                    '2000-3000 rw-p 00000000 00:00 0 [heap]',
                    '3000-4000 rw-p 00001000 08:01 55 /usr/lib/libc.so.6',
                    '4000-5000 rw-s 00000000 00:01 0',
                ].join('\n'),
            ),
        );
        expect(regions.map(r => r.privateAnonymous === true)).toEqual([true, false, false, false]);
    });

    it('gives a shared mapping without a name no path', () => {
        const [region] = sharedReadableRegionsOf(
            parseProcMaps('7e8740000000-7e8740200000 rw-s 00000000 00:01 1026'),
        );
        expect(region?.shared).toEqual({ id: '00:01:1026', fileOffset: 0n });
    });

    it('throws on a shared mapping line missing its offset or file', () => {
        expect(() => parseProcMaps('7e8740000000-7e8740200000 rw-s')).toThrow(/without its offset/);
    });
});

const fsError = (code: string): Error => Object.assign(new Error(code), { code });

describe('LinuxProcMemoryReader.open', () => {
    afterEach(() => vi.restoreAllMocks());

    it.each(['ENOENT', 'ESRCH', 'EACCES', 'EPERM'])(
        'is null for a process whose files fail with %s (exited, or not ours)',
        code => {
            vi.spyOn(fs, 'readFileSync').mockImplementation(() => {
                throw fsError(code);
            });
            expect(LinuxProcMemoryReader.open(4242)).toBeNull();
        },
    );

    it('throws an I/O error instead of reading it as "not ours"', () => {
        vi.spyOn(fs, 'readFileSync').mockImplementation(() => {
            throw fsError('EIO');
        });
        expect(() => LinuxProcMemoryReader.open(4242)).toThrow('EIO');
    });

    it('throws a malformed maps line (a parse bug) instead of reading it as "not ours"', () => {
        vi.spyOn(fs, 'readFileSync').mockReturnValue(
            '7e8673000000-7e8673800000 rw-s zz 00:06 1234 /dev/x\n',
        );
        expect(() => LinuxProcMemoryReader.open(4242)).toThrow(/shared mapping/);
    });
});

const onLinux = process.platform === 'linux';

describe.runIf(onLinux)('MONO-04: LinuxProcMemoryReader.findModule, on this process', () => {
    /* a library node has loaded: the first the kernel lists that is a file named lib….so… */
    const libraryOf = (reader: LinuxProcMemoryReader): { file: string; start: bigint } => {
        const maps = parseProcMaps(fs.readFileSync(`/proc/${reader.pid}/maps`, 'utf8'));
        const found = maps.find(m => /\/libc\.(so\.6|musl[^/]*)$/.test(m.pathname));
        guardNotNull(found, 'node loads a C library');
        return { file: found.pathname, start: found.start };
    };

    it('gives a loaded library by its file name: its base, and the build id its file has', () => {
        const reader = LinuxProcMemoryReader.open(process.pid);
        guardNotNull(reader, 'this process can be read');
        const { file, start } = libraryOf(reader);
        const build = { kind: 'id', id: readElfBuildId(file) };
        expect(reader.findModule(path.basename(file))).toEqual({ base: start, build });
        expect(reader.findModule('libnot-loaded.so')).toBeNull();
        /* the whole name, not part of a path */
        expect(reader.findModule(path.basename(path.dirname(file)))).toBeNull();
        reader.close();
    });
});

describe('LinuxProcMemoryReader.findModule, in a game under Proton', () => {
    it('MONO-26: gives a Windows library by its file name, with the id of its headers', () => {
        const id = '8a9aa6d976cb69489e87c4330cf86369';
        const [base, image] = [0x6ff0_0000n, fakePeImage(id)];
        const map = (start: bigint, pathname: string) => ({
            start,
            end: start + 0x1000n,
            readable: true,
            pathname,
        });
        const reader: LinuxProcMemoryReader = Object.assign(
            Object.create(LinuxProcMemoryReader.prototype),
            {
                mappings: [map(base, '/home/user/Game/mono.dll'), map(base + 0x1000n, '')],
                read: (at: bigint, n: number) =>
                    image.subarray(Number(at - base), Number(at - base) + n),
            },
        );
        expect(reader.findModule('mono.dll')).toEqual({ base, build: { kind: 'id', id } });
        expect(reader.findModule('other.dll')).toBeNull();
    });
});

describe('LinuxProcMemoryReader.isValidRange', () => {
    it('is true only inside one readable mapping', () => {
        const map = (start: bigint, end: bigint, readable = true) => ({
            start,
            end,
            readable,
            pathname: '',
        });
        const reader: LinuxProcMemoryReader = Object.assign(
            Object.create(LinuxProcMemoryReader.prototype),
            {
                mappings: [
                    map(0x10000n, 0x11000n),
                    map(0x11000n, 0x12000n, false),
                    map(0x20000n, 0x21000n),
                ],
            },
        );
        const valid = (at: bigint, n: number) => reader.isValidRange(at, n);
        expect([valid(0x10000n, 1), valid(0x10fffn, 1), valid(0x20000n, 0x1000)]).toEqual([
            true,
            true,
            true,
        ]);
        /* across an end, unreadable, in a gap, before the first and past the last */
        expect([
            valid(0x10fffn, 2),
            valid(0x11000n, 1),
            valid(0x1ffffn, 1),
            valid(0xffffn, 1),
            valid(0x21000n, 1),
            valid(0x20000n, 0),
        ]).toEqual([false, false, false, false, false, false]);
    });
});

describe('LinuxProcMemoryReader.refreshMappings', () => {
    afterEach(() => vi.restoreAllMocks());
    /* the constructor is private (it needs a live fd); a bare instance has all refresh reads */
    const bare = (): LinuxProcMemoryReader =>
        Object.assign(Object.create(LinuxProcMemoryReader.prototype) as LinuxProcMemoryReader, {
            pid: 4242,
            mappings: [{ start: 1n, end: 2n, readable: true, pathname: '' }],
        });

    it('keeps the old mappings when the process exited', () => {
        vi.spyOn(fs, 'readFileSync').mockImplementation(() => {
            throw fsError('ENOENT');
        });
        const reader = bare();
        reader.refreshMappings();
        expect(reader.isValidRange(0x10000n, 1)).toBe(false);
        expect(reader.imageRegions()).toEqual([]);
    });

    it('throws an I/O error instead of keeping stale mappings', () => {
        vi.spyOn(fs, 'readFileSync').mockImplementation(() => {
            throw fsError('EIO');
        });
        expect(() => bare().refreshMappings()).toThrow('EIO');
    });
});
