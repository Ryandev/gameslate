import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fuzzParameters } from '../../testing/fuzz-settings.js';
import {
    DREAMCAST_BUILD_ID,
    dreamcastBuildId,
    firstSectorData,
    highDensityDataTracks,
    parseGdi,
    readIpBin,
    COOKED_SECTOR_BYTES,
    IP_BIN_META_BYTES,
    RAW_SECTOR_BYTES,
} from './dreamcast-disc.js';

/*
 * Property tests of the Dreamcast readers: a `.gdi`'s text and IP.BIN's bytes, both from an image
 * the player picked. For any input each returns null or a value that holds together (a track
 * list as long as the count it says, a disc whose build id has the shape a pack pins, a sector
 * no longer than the sector) or throws an Error. None of them has a read callback: the sector
 * they are handed is the whole of what they look at. Run counts and the seed come from the
 * environment (`testing/fuzz-settings.ts`).
 */
const PARAMS = fuzzParameters();
const TIMEOUT_MS = 60_000;

function orError<T>(run: () => T): T | null {
    try {
        return run();
    } catch (error) {
        /* Recovered: a table or sector that can't be read is refused with an Error, which the
         * property allows; anything else fails the test. */
        if (!(error instanceof Error)) throw error;
        return null;
    }
}

const trackLine = fc
    .record({
        number: fc.nat({ max: 99 }),
        lba: fc.oneof(fc.constant(45000), fc.nat({ max: 400000 })),
        type: fc.constantFrom(0, 4, 7),
        sector: fc.constantFrom(2352, 2048, 2336, 0),
        file: fc.oneof(
            fc.constantFrom('track01.bin', '"track 02.raw"'),
            fc.string({ maxLength: 8 }),
        ),
    })
    .map(t => `${t.number} ${t.lba} ${t.type} ${t.sector} ${t.file} 0`);
const gdiText = fc.oneof(
    fc.string({ maxLength: 120 }),
    fc
        .tuple(fc.array(trackLine, { maxLength: 6 }), fc.constantFrom('\n', '\r\n'), fc.boolean())
        .chain(([lines, eol, honest]) =>
            fc
                .nat({ max: 8 })
                .map(count => [String(honest ? lines.length : count), ...lines].join(eol)),
        ),
);

const text = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0) & 0xff);
const ipBin = fc
    .record({
        product: fc.oneof(
            fc.constantFrom('T-00001', 'MK-51000   ', 'T1234\0\0\0'),
            fc.string({ maxLength: 12 }),
        ),
        version: fc.oneof(
            fc.constantFrom('V1.002', 'V9.999', 'V1.00'),
            fc.string({ maxLength: 6 }),
        ),
        deviceInfo: fc.oneof(
            fc.constantFrom('GD-ROM1/1', 'GD-ROM2/3', 'GD-ROM99/99'),
            fc.string({ maxLength: 16 }),
        ),
        hardwareId: fc.oneof(fc.constant('SEGA SEGAKATANA'), fc.string({ maxLength: 15 })),
        filler: fc.uint8Array({ minLength: IP_BIN_META_BYTES, maxLength: IP_BIN_META_BYTES + 32 }),
    })
    .map(d => {
        const sector = Uint8Array.from(d.filler);
        sector.set(text(d.hardwareId.padEnd(15).slice(0, 15)), 0);
        sector.set(text(d.deviceInfo.padEnd(16).slice(0, 16)), 0x20);
        sector.set(text(d.product.padEnd(10).slice(0, 10)), 0x40);
        sector.set(text(d.version.padEnd(6).slice(0, 6)), 0x4a);
        return sector;
    });

describe('parseGdi properties', () => {
    it(
        'returns null, throws an Error, or lists as many tracks as the first line says',
        () => {
            fc.assert(
                fc.property(gdiText, s => {
                    const tracks = orError(() => parseGdi(s));
                    if (tracks === null) return;
                    expect(Number(s.split(/\r?\n/)[0]?.trim())).toBe(tracks.length);
                    for (const t of tracks) {
                        expect([RAW_SECTOR_BYTES, COOKED_SECTOR_BYTES]).toContain(t.sectorBytes);
                    }
                    orError(() => highDensityDataTracks(tracks));
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'finishes on long runs of digits and whitespace',
        () => {
            fc.assert(
                fc.property(
                    fc.constantFrom(' ', '\t', '1', '\r', '\n', '"'),
                    fc.integer({ min: 1000, max: 20000 }),
                    (unit, n) => {
                        /* the property is that both return (a hang fails by vitest's timeout) */
                        const answers = [
                            orError(() => parseGdi(`1\n1 45000 4 2352 ${unit.repeat(n)}`)),
                            orError(() => parseGdi(`1\n${unit.repeat(n)}`)),
                        ];
                        expect(answers).toHaveLength(2);
                    },
                ),
                { ...PARAMS, numRuns: 20 },
            );
        },
        TIMEOUT_MS,
    );
});

describe('firstSectorData properties', () => {
    it(
        'returns null, throws an Error, or at most a cooked sector of the head it was given',
        () => {
            fc.assert(
                fc.property(
                    fc.uint8Array({ maxLength: 2600 }),
                    fc.constantFrom(RAW_SECTOR_BYTES, COOKED_SECTOR_BYTES),
                    (head, sectorBytes) => {
                        const data = orError(() => firstSectorData(head, sectorBytes));
                        for (const d of data === null ? [] : [data]) {
                            expect(d.length).toBeLessThanOrEqual(COOKED_SECTOR_BYTES);
                        }
                    },
                ),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );
});

describe('readIpBin properties', () => {
    it(
        'returns null, throws an Error, or names a disc with a pinnable build id',
        () => {
            fc.assert(
                fc.property(fc.oneof(fc.uint8Array({ maxLength: 600 }), ipBin), sector => {
                    const disc = orError(() => readIpBin(sector));
                    if (disc === null) return;
                    expect(dreamcastBuildId(disc)).toMatch(DREAMCAST_BUILD_ID);
                    expect(disc.ipBin.length).toBe(IP_BIN_META_BYTES);
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );

    it(
        'is null for a sector too short for IP.BIN',
        () => {
            fc.assert(
                fc.property(fc.uint8Array({ maxLength: IP_BIN_META_BYTES - 1 }), sector => {
                    expect(readIpBin(sector)).toBeNull();
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );
});
