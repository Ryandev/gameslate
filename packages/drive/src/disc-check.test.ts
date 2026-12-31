import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeGameCubeDisc } from '../../sources/src/platforms/gamecube/testing/gamecube-fakes.js';
import { fakePsxImage } from '../../sources/src/platforms/psx/testing/psx-fakes.js';
import { runDrive } from './drive.js';
import { checkGameCubeDisc } from './gamecube/gamecube-disc-check.js';
import { checkPsxDisc } from './psx/psx-disc-check.js';
import { dataSum, kindOfSector, writeRepairCodes, writeSum } from './psx/psx-sector.js';

const SECTOR = 2352;
const sha1 = (bytes: Uint8Array) => createHash('sha1').update(bytes).digest('hex');

let dir = '';
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'disc-check-'));
});
afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true });
});
const written = (bytes: Uint8Array, name = 'disc.bin') => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, bytes);
    return file;
};

/** A sector with made-up data and right codes; its address is the one its place on a disc gives. */
function sector(at: number, form: 'form1' | 'form2'): Buffer {
    const s = Buffer.alloc(SECTOR);
    s.fill(0xff, 1, 11);
    s.set([0x00, 0x02, at, 2], 12);
    const submode = form === 'form2' ? 0x64 : 0x08;
    s.set([1, 0, submode, 0, 1, 0, submode, 0], 16);
    for (let i = 24; i < (form === 'form2' ? 2348 : 2072); i++)
        s[i] = (i * 7 + at * 31 + (i >> 5)) & 0xff;
    writeSum(s, form, dataSum(s, form));
    if (form === 'form1') writeRepairCodes(s);
    return s;
}
const disc = () => [sector(0, 'form1'), sector(1, 'form2'), sector(2, 'form1'), sector(3, 'form2')];
const check = (sectors: Buffer[]) => checkPsxDisc(written(Buffer.concat(sectors)));
const sha1s = (facts: string[]) =>
    facts.filter(f => f.startsWith('sha1')).map(f => f.replace(/^.*: /, ''));

describe('checkPsxDisc', () => {
    it('TEMPLATE-26: works the codes out as another program does', () => {
        /* what a separate C program, written apart from this one, says of the same bytes */
        expect(sha1(Buffer.concat(disc()))).toBe('d02eaffd0a63e2e653a0123c3452b0fcc0169c7a');
        const { facts, problems } = check(disc());
        expect(problems).toEqual([]);
        expect(sha1s(facts)).toEqual([
            'd02eaffd0a63e2e653a0123c3452b0fcc0169c7a',
            '394056bd50a05826376e10028e2bcc1e9a5fe326',
            'd02eaffd0a63e2e653a0123c3452b0fcc0169c7a',
            '394056bd50a05826376e10028e2bcc1e9a5fe326',
        ]);
        expect(facts).toContain(
            'video and sound sectors: 2 with their optional checksum, 0 without',
        );
    });

    it('TEMPLATE-26: finds the published disc behind empty checksums and odd repair codes', () => {
        const good = disc();
        const cleared = disc();
        for (const s of [cleared[1], cleared[3]]) if (s) writeSum(s, 'form2', 0);
        const ours = disc();
        if (ours[1]) writeSum(ours[1], 'form2', 0);
        ours[2]?.fill(0, 2076);
        const { facts, problems } = check(ours);
        expect(problems).toEqual([]);
        expect(facts).toContain("sectors whose repair codes aren't the standard ones: 1");
        expect(facts).toContain(
            'video and sound sectors: 1 with their optional checksum, 1 without',
        );
        const sums = sha1s(facts);
        expect(sums[0]).toBe(sha1(Buffer.concat(ours)));
        expect(sums[3]).toBe(sha1(Buffer.concat(cleared)));
        expect(sums[1]).not.toBe(sums[3]);
        expect(sums[2]).not.toBe(sha1(Buffer.concat(good)));
    });

    it.each([
        ['a file', 0],
        ['video or sound', 1],
    ])('TEMPLATE-26: names a sector whose data is damaged in %s', (_, at) => {
        const broken = disc();
        const s = broken[at];
        if (s) s[500] = (s[500] ?? 0) ^ 1;
        expect(check(broken).problems).toEqual([
            `sectors whose data doesn't match their own checksum: 1 (${at})`,
        ]);
    });

    it('TEMPLATE-26: leaves the sound tracks after the data out, and tells data among them', () => {
        const sound = Buffer.alloc(SECTOR, 3);
        const { facts, problems } = check([...disc(), sound]);
        expect(problems).toEqual([]);
        expect(sha1s(facts)[0]).toBe(sha1(Buffer.concat(disc())));
        expect(facts).toContain('sectors after the data (sound tracks), left out: 1');
        const headerLost = disc();
        headerLost[1]?.fill(9, 0, 12);
        expect(check(headerLost).problems).toEqual([
            "sectors whose data doesn't match their own checksum: 2 (2 3)",
        ]);
    });

    it('TEMPLATE-26: tells an image cut inside a sector, and one with no raw sectors', () => {
        const cut = written(Buffer.concat(disc()).subarray(0, 3 * SECTOR + 100));
        expect(checkPsxDisc(cut).problems).toEqual(['the file ends 100 bytes into a sector']);
        expect(check([Buffer.alloc(SECTOR)]).problems).toEqual([
            'no raw 2352-byte data sector at its start',
        ]);
    });

    it('reads a disc larger than one read', () => {
        const many = Array.from({ length: 1100 }, (_, i) => sector(i % 60, 'form1'));
        const { facts, problems } = check(many);
        expect(problems).toEqual([]);
        expect(facts[0]).toBe('data sectors: 1100');
        expect(sha1s(facts)[0]).toBe(sha1(Buffer.concat(many)));
        expect(kindOfSector(many[0] ?? Buffer.alloc(SECTOR))).toBe('form1');
    });
});

/** A GameCube image with a program and three files, the second at `at`. */
function gameCube({ at = 0x2004, bytes = 0x3000 } = {}): Buffer {
    const image = Buffer.from(fakeGameCubeDisc('TEST01', 0, 0, { bytes }));
    image.writeUInt32BE(0x500, 0x420);
    image.writeUInt32BE(0x1000, 0x424);
    image.writeUInt32BE(0x100, 0x500);
    image.writeUInt32BE(0x20, 0x500 + 0x90);
    image.fill(0x5a, 0x600, 0x620);
    const names = Buffer.from('data\0a.bin\0b.bin\0c.bin\0');
    const entries: Array<[number, number, number]> = [
        [0x01000000, 0, 5],
        [0x01000000, 0, 5],
        [5, 0x2000, 4],
        [11, at, 4],
        [17, 0x2010, 0x10],
    ];
    entries.flat().forEach((word, i) => image.writeUInt32BE(word, 0x1000 + i * 4));
    names.copy(image, 0x1000 + entries.length * 12);
    image.writeUInt32BE(entries.length * 12 + names.length, 0x428);
    return image;
}
const CUT = 'a whole disc is 1459978240 bytes: this one is cut or repacked';

describe('checkGameCubeDisc', () => {
    it('TEMPLATE-26: gives the program’s sha1 and counts the files', () => {
        const image = gameCube();
        const { facts, problems } = checkGameCubeDisc(written(image));
        expect(facts).toContain(`program (main.dol) sha1: ${sha1(image.subarray(0x500, 0x620))}`);
        expect(facts).toContain('files: 3');
        expect(problems).toEqual([CUT]);
    });

    it('TEMPLATE-26: names a file the console can’t start a read at, and one past the end', () => {
        expect(checkGameCubeDisc(written(gameCube({ at: 0x2006 }))).problems).toEqual([
            CUT,
            "files that start off a multiple of 4, where the console can't read: 1 (b.bin)",
        ]);
        expect(checkGameCubeDisc(written(gameCube({ at: 0x2ffe }))).problems[2]).toBe(
            "files that end past the image's end: 1 (b.bin)",
        );
    });

    it('TEMPLATE-26: finds nothing wrong with a whole disc', () => {
        const file = written(gameCube());
        /* the rest of a whole disc, as a hole in the file */
        fs.truncateSync(file, 1_459_978_240);
        expect(checkGameCubeDisc(file).problems).toEqual([]);
    });
});

describe('drive disc-check', () => {
    it('TEMPLATE-26: says which build it is and exits 1 when the copy isn’t whole, naming no path', async () => {
        const said: string[] = [];
        vi.spyOn(process.stdout, 'write').mockImplementation(text => said.push(String(text)) > 0);
        /* the fake disc's sectors carry no checksums */
        written(fakePsxImage().image, 'game.bin');
        const cue = 'FILE "game.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\n';
        expect(await runDrive(['disc-check', written(Buffer.from(cue), 'game.cue')])).toBe(1);
        const text = said.join('');
        expect(text).toMatch(/^build id: SLUS-01041\.[0-9a-f]{8}\n/);
        expect(text).toContain('WRONG: ');
        expect(text).not.toContain(dir);
        const gcm = written(gameCube(), 'game.gcm');
        fs.truncateSync(gcm, 1_459_978_240);
        expect(await runDrive(['disc-check', gcm])).toBe(0);
        expect(said.join('')).toContain('nothing wrong found');
    });
});
