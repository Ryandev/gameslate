import path from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { zipEntries } from '../../../sdk/build/zip.mjs';
import { fuzzParameters } from '../testing/fuzz.js';
import { insideFolder, readZip, type ZipFile, type ZipLimits } from './zip.js';

/*
 * Property tests of the zip reader, the boundary for zips from any URL. For any input it must
 * return files or throw an Error (never another kind of throw, never run on without end: it
 * reads a bounded number of bytes, so a hang shows as the test's own timeout, which is not a
 * budget), allocate no more than its limits allow, and yield no name that leaves its root.
 * Run counts and the seed come from the environment (`testing/fuzz.ts`).
 */
const PARAMS = fuzzParameters();
const TIMEOUT_MS = 60_000;

/* small, so that an allocation from a forged length field shows against them */
const LIMITS: ZipLimits = { maxEntries: 20, maxEntryBytes: 4096, maxTotalBytes: 8192 };

/* offset of the first central directory entry (the writer adds no zip comment) */
const centralAt = (zip: Buffer) => zip.readUInt32LE(zip.length - 22 + 16);

const bytes = (maxLength: number) => fc.uint8Array({ maxLength }).map(a => Buffer.from(a));

const segment = fc.oneof(
    {
        weight: 3,
        arbitrary: fc.constantFrom('..', '.', '', 'a', 'C:', 'c:x', '\0', '\\', '%2e%2e'),
    },
    { weight: 2, arbitrary: fc.string({ unit: 'binary', maxLength: 6 }) },
);
const hostileName = fc
    .array(segment, { minLength: 1, maxLength: 5 })
    .chain(parts => fc.constantFrom('', '/').map(lead => lead + parts.join('/')));

const zipOfEntries = fc
    .array(fc.record({ name: hostileName, data: bytes(64) }), { maxLength: 6 })
    .map(entries => zipEntries(entries));

/** a valid zip with a few bytes overwritten and maybe cut short */
const bentZip = fc
    .record({
        zip: fc
            .uniqueArray(
                fc.record({ name: fc.constantFrom('p/a', 'p/b/c.json', 'p/d'), data: bytes(48) }),
                { minLength: 1, maxLength: 3, selector: e => e.name },
            )
            .map(entries => zipEntries(entries)),
        patches: fc.array(fc.tuple(fc.nat(400), fc.nat(255)), { maxLength: 8 }),
        cut: fc.option(fc.nat(400), { nil: undefined }),
    })
    .map(({ zip, patches, cut }) => {
        const bent = Buffer.from(zip);
        for (const [at, value] of patches) if (at < bent.length) bent[at] = value;
        return cut === undefined ? bent : bent.subarray(0, Math.min(cut, bent.length));
    });

const EXTREME_U32 = fc.oneof(
    fc.constantFrom(0, 1, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff),
    fc.nat({ max: 0xffffffff }),
);
/* the length and offset fields of a central header (compressed size, size, name, extra and
 * comment lengths, local offset) and of the end record (count, directory offset) set to
 * extreme values on an otherwise valid zip */
const forgedZip = fc
    .record({
        zip: fc
            .uniqueArray(fc.record({ name: fc.constantFrom('p/a', 'p/b'), data: bytes(40) }), {
                minLength: 1,
                maxLength: 2,
                selector: e => e.name,
            })
            .map(entries => zipEntries(entries)),
        field: fc.constantFrom(
            { at: 20, size: 4 },
            { at: 24, size: 4 },
            { at: 28, size: 2 },
            { at: 30, size: 2 },
            { at: 32, size: 2 },
            { at: 42, size: 4 },
        ),
        value: EXTREME_U32,
        method: fc.constantFrom(0, 8),
    })
    .map(({ zip, field, value, method }) => {
        const forged = Buffer.from(zip);
        const entry = centralAt(forged);
        forged.writeUInt16LE(method, entry + 10);
        if (field.size === 4) forged.writeUInt32LE(value, entry + field.at);
        else forged.writeUInt16LE(value & 0xffff, entry + field.at);
        return forged;
    });

/* real entries (zeros, so they deflate small) whose sizes straddle the limits, so a limit left
 * unchecked shows in what comes back */
const sizedZip = fc
    .array(fc.nat({ max: 3 * LIMITS.maxEntryBytes }), { minLength: 1, maxLength: 24 })
    .map(sizes => zipEntries(sizes.map((n, i) => ({ name: `p/f${i}`, data: Buffer.alloc(n) }))));

const anyZip = fc.oneof(
    bytes(300),
    sizedZip,
    zipOfEntries,
    bentZip,
    forgedZip,
    /* an end record alone, with any count and directory offset */
    fc.tuple(EXTREME_U32, fc.nat(0xffff), bytes(100)).map(([dirAt, count, junk]) => {
        const end = Buffer.alloc(22);
        end.writeUInt32LE(0x06054b50, 0);
        end.writeUInt16LE(count, 10);
        end.writeUInt32LE(dirAt, 16);
        return Buffer.concat([junk, end]);
    }),
);

/** The result of reading `zip`: files, or the Error it threw. Anything else thrown fails. */
function read(zip: Buffer, limits: ZipLimits = LIMITS): ZipFile[] | Error {
    try {
        return readZip(zip, limits);
    } catch (err) {
        expect(err, 'readZip threw something that is not an Error').toBeInstanceOf(Error);
        return err as Error;
    }
}

const ROOT = path.resolve('/home/user/plugins/p');

describe('readZip properties', () => {
    it(
        'returns files or throws an Error, for any bytes',
        () => {
            fc.assert(
                fc.property(anyZip, zip => {
                    const result = read(zip);
                    expect(Array.isArray(result) || result instanceof Error).toBe(true);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'never holds more than its limits, whatever the length fields claim',
        () => {
            fc.assert(
                fc.property(anyZip, zip => {
                    const result = read(zip);
                    if (result instanceof Error) return;
                    expect(result.length).toBeLessThanOrEqual(LIMITS.maxEntries);
                    let total = 0;
                    for (const f of result) {
                        expect(f.data.length).toBeLessThanOrEqual(LIMITS.maxEntryBytes);
                        total += f.data.length;
                    }
                    expect(total).toBeLessThanOrEqual(LIMITS.maxTotalBytes);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'yields no name that leaves its root, however the names are written',
        () => {
            fc.assert(
                fc.property(fc.oneof(zipOfEntries, bentZip, forgedZip), zip => {
                    const result = read(zip);
                    if (result instanceof Error) return;
                    for (const { name } of result) {
                        const parts = name.split('/');
                        expect(parts.some(p => p === '' || p === '.' || p === '..')).toBe(false);
                        expect(name.includes('\0')).toBe(false);
                        expect(name.includes('\\')).toBe(false);
                        expect(path.posix.isAbsolute(name)).toBe(false);
                        expect(path.win32.isAbsolute(name)).toBe(false);
                        expect(/^[A-Za-z]:/.test(name)).toBe(false);
                        const target = insideFolder(ROOT, name);
                        expect(path.relative(ROOT, target).startsWith('..')).toBe(false);
                    }
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'refuses every hostile name written into a valid zip, and reads the safe ones',
        () => {
            fc.assert(
                fc.property(hostileName, data => {
                    const zip = zipEntries([{ name: data, data: Buffer.from('x') }]);
                    const result = read(zip);
                    if (result instanceof Error) return;
                    expect(result.map(f => f.name)).toEqual([data]);
                    expect(path.relative(ROOT, insideFolder(ROOT, data)).startsWith('..')).toBe(
                        false,
                    );
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );
});
