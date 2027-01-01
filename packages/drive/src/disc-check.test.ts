import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeGameCubeDisc } from '../../sources/src/platforms/gamecube/testing/gamecube-fakes.js';
import { fakePsxImage } from '../../sources/src/platforms/psx/testing/psx-fakes.js';
import type { DiscReport } from './common/disc-report.js';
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

/** Minute, second and frame, two decimal digits a byte, as a disc writes the place of a sector. */
const addressOf = (at: number): number[] =>
    [Math.floor((at + 150) / 4500), Math.floor((at + 150) / 75) % 60, (at + 150) % 75].map(v =>
        Number.parseInt(String(v), 16),
    );

/** A sector with made-up data and right codes; its address is the one its place on a disc gives. */
function sector(at: number, form: 'form1' | 'form2'): Buffer {
    const s = Buffer.alloc(SECTOR);
    s.fill(0xff, 1, 11);
    s.set([...addressOf(at), 2], 12);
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
const sha1s = ({ sha1: own, facts }: DiscReport) =>
    [`sha1: ${own}`, ...facts]
        .filter(f => /^(sha1|to look up)/.test(f))
        .map(f => f.replace(/^.*: /, ''));

describe('checkPsxDisc', () => {
    it('TEMPLATE-26: works the codes out as another program does', () => {
        /* what a separate C program, written apart from this one, says of the same bytes */
        expect(sha1(Buffer.concat(disc()))).toBe('d02eaffd0a63e2e653a0123c3452b0fcc0169c7a');
        const report = check(disc());
        expect(report.wrong).toEqual([]);
        expect(sha1s(report)).toEqual([
            'd02eaffd0a63e2e653a0123c3452b0fcc0169c7a',
            '394056bd50a05826376e10028e2bcc1e9a5fe326',
            'd02eaffd0a63e2e653a0123c3452b0fcc0169c7a',
            '394056bd50a05826376e10028e2bcc1e9a5fe326',
        ]);
        expect(report.facts).toContain(
            'video and sound sectors in them: 2 with their optional checksum, 0 without',
        );
    });

    it('TEMPLATE-26: finds the published disc behind empty checksums and odd repair codes', () => {
        const good = disc();
        const cleared = disc();
        for (const s of [cleared[1], cleared[3]]) if (s) writeSum(s, 'form2', 0);
        const ours = disc();
        if (ours[1]) writeSum(ours[1], 'form2', 0);
        ours[2]?.fill(0, 2076);
        const report = check(ours);
        expect(report.wrong).toEqual([]);
        expect(report.facts).toContain("sectors whose repair codes aren't the standard ones: 1");
        expect(report.facts).toContain(
            'video and sound sectors in them: 1 with their optional checksum, 1 without',
        );
        const sums = sha1s(report);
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
        expect(check(broken).wrong).toEqual([
            `sectors whose data doesn't match their own checksum: 1 (${at})`,
        ]);
    });

    it('TEMPLATE-26: tells an image cut inside a sector', () => {
        const cut = Buffer.concat(disc()).subarray(0, 3 * SECTOR + 100);
        const report = checkPsxDisc(written(cut));
        expect(report.wrong).toEqual(['the file ends 100 bytes into a sector']);
        expect(sha1s(report)[0]).toBe(sha1(cut));
    });

    it('TEMPLATE-26: says when a disc’s own size can’t be read', () => {
        expect(check(disc()).notChecked).toEqual([
            "the disc's own size or its folders can't be read, so nothing says what may be missing",
        ]);
    });

    it('reads a disc larger than one read', () => {
        const many = Array.from({ length: 1100 }, (_, i) => sector(i, 'form1'));
        const report = check(many);
        expect(report.wrong).toEqual([]);
        expect(report.facts[0]).toBe('data sectors: 1100');
        expect(sha1s(report)[0]).toBe(sha1(Buffer.concat(many)));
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
        const report = checkGameCubeDisc(written(image));
        expect(report.facts).toContain(
            `program (main.dol) sha1: ${sha1(image.subarray(0x500, 0x620))}`,
        );
        expect(report.facts).toContain('files: 3');
        expect(report.wrong).toEqual([CUT]);
    });

    it('TEMPLATE-26: names a file the console can’t start a read at, and one past the end', () => {
        expect(checkGameCubeDisc(written(gameCube({ at: 0x2006 }))).wrong).toEqual([
            CUT,
            "files that start off a multiple of 4, where the console can't read: 1 (b.bin)",
        ]);
        expect(checkGameCubeDisc(written(gameCube({ at: 0x2ffe }))).wrong[2]).toBe(
            "files that end past the image's end: 1 (b.bin)",
        );
    });

    it('TEMPLATE-26: finds nothing wrong with a whole disc', () => {
        const file = written(gameCube());
        /* the rest of a whole disc, as a hole in the file */
        fs.truncateSync(file, 1_459_978_240);
        expect(checkGameCubeDisc(file).wrong).toEqual([]);
    });
});

/** What `drive disc-check` prints of a file, and its exit code. */
async function said(file: string): Promise<{ code: number; text: string; last: string }> {
    const out: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation(t => out.push(String(t)) > 0);
    try {
        const code = await runDrive(['disc-check', file]);
        const text = out.join('');
        return { code, text, last: text.trimEnd().split('\n').at(-1) ?? '' };
    } finally {
        spy.mockRestore();
    }
}

const at = (sectors: Buffer[], i: number) => sectors[i] ?? Buffer.alloc(0);
const GAP_SECTORS = 2;
/**
 * The fake disc made whole: 64 sectors, each with its header, address and codes; the volume
 * descriptor states 64. SYSTEM.CNF and the program end at sector 27; what follows holds made-up
 * data but for a closing gap.
 */
function wholeDisc({ stated = 64 } = {}): Buffer[] {
    const { image } = fakePsxImage();
    const sectors = Array.from({ length: 64 }, (_, at) =>
        Buffer.from(image.subarray(at * SECTOR, (at + 1) * SECTOR)),
    );
    sectors.forEach((s, at) => {
        const made = sector(at, 'form1');
        const used = at >= 16 && at < 27;
        const blank = at >= 64 - GAP_SECTORS;
        made.copy(s, 0, 0, used ? 24 : SECTOR);
        if (blank) s.fill(0, 16);
        s.set(addressOf(at), 12);
        if (at === 16) s.writeUInt32LE(stated, 24 + 80);
        writeSum(s, 'form1', dataSum(s, 'form1'));
        writeRepairCodes(s);
    });
    return sectors;
}
/** The disc with one more file in its root folder, ten sectors from 60 on; `sound` marks it a sound track's name. */
function withFileAt60(sectors: Buffer[], sound = false): Buffer[] {
    const root = at(sectors, 18);
    const entry = Buffer.alloc(33 + 5 + 14);
    entry[0] = entry.length;
    entry.writeUInt32LE(60, 2);
    entry.writeUInt32LE(10 * 2048, 10);
    entry[32] = 5;
    entry.write('A.B;1', 33);
    if (sound) entry.set([0x45, 0x55, 0x58, 0x41], 38 + 4);
    let end = 24;
    while (root[end]) end += root[end] ?? 0;
    entry.copy(root, end);
    writeSum(root, 'form1', dataSum(root, 'form1'));
    writeRepairCodes(root);
    return sectors;
}
/** The closing gap as some discs have it: blank video sectors with their optional checksum filled in. */
function closeWithChecksums(sectors: Buffer[]): void {
    for (const s of sectors.slice(-GAP_SECTORS)) {
        s.fill(0, 16);
        s.writeUInt8(0x20, 18);
        s.writeUInt8(0x20, 22);
        writeSum(s, 'form2', dataSum(s, 'form2'));
    }
}
const image = (sectors: Buffer[], name = 'game.bin') => written(Buffer.concat(sectors), name);

describe('drive disc-check on a PlayStation disc', () => {
    it('TEMPLATE-26: passes a whole disc, and says only what it checked', async () => {
        const { code, text, last } = await said(image(wholeDisc()));
        expect(text).not.toMatch(/WRONG|NOT CHECKED/);
        expect(code).toBe(0);
        expect(text).toMatch(/^build id: SLUS-01041\.[0-9a-f]{8}\n/);
        expect(last).toMatch(/^checked: every data sector is in its place/);
        expect(last).toContain('2 sectors are blank');
    });

    it.each<[string, (d: Buffer[]) => Buffer[], string]>([
        [
            'its end missing',
            d => d.slice(0, 50),
            'NOT CHECKED: it is 14 sectors short of the 64 the disc states, and no file lies past its end: nothing says what the missing ones held; give the cue sheet if the sound is in other files',
        ],
        [
            'its end and a file with it missing',
            d => withFileAt60(d).slice(0, 62),
            'WRONG: 2 sectors fewer than the 64 the disc states',
        ],
        [
            'its end missing and damaged data',
            d => (at(d, 40).writeUInt8(77, 700), d.slice(0, 50)),
            'WRONG: 14 sectors fewer than the 64 the disc states',
        ],
        [
            'closing sectors missing after blank ones that carry a checksum',
            d => (closeWithChecksums(d), d.slice(0, 63)),
            'NOT CHECKED: it is 1 sectors short of the 64 the disc states',
        ],
        [
            'its last half blank',
            d => d.map((s, i) => (i < 32 ? s : Buffer.alloc(SECTOR))),
            'NOT CHECKED: 32 sectors after the data are all blank',
        ],
        [
            'sectors gone from the middle',
            d => [...d.slice(0, 30), ...d.slice(33)],
            'WRONG: sectors out of their place on the disc: 31 (30 31 32',
        ],
        [
            'a file that lies past its end',
            withFileAt60,
            'WRONG: a file on the disc ends at sector 70, past the 64 this copy holds',
        ],
        [
            'a file blanked',
            d => d.map((s, i) => (i < 25 ? s : Buffer.alloc(SECTOR))),
            'WRONG: sectors with no data header: 2 (25 26)',
        ],
        [
            'a broken mode byte',
            d => (at(d, 40).writeUInt8(1, 15), d),
            'NOT CHECKED: sectors of another mode: 1 (40)',
        ],
        [
            'one lost sync pattern',
            d => (at(d, 40).fill(9, 0, 12), d),
            'WRONG: sectors with no data header: 1 (40)',
        ],
        [
            'data after its first sound',
            d => (at(d, 40).fill(9), at(d, 41).fill(9), d),
            'WRONG: sectors with no data header: 2 (40 41)',
        ],
        [
            'damaged data',
            d => (at(d, 40).writeUInt8(77, 700), d),
            "WRONG: sectors whose data doesn't match their own checksum: 1 (40)",
        ],
    ])('TEMPLATE-26: never passes a copy with %s', async (_, spoil, words) => {
        const { code, text, last } = await said(image(spoil(wholeDisc())));
        expect(text).toContain(words);
        expect(code).toBe(1);
        expect(last).toBe("this copy isn't shown to be whole");
    });

    it('TEMPLATE-26: a sound track named in a folder is no file of the data track', async () => {
        expect((await said(image(withFileAt60(wholeDisc(), true)))).code).toBe(0);
    });

    it('TEMPLATE-26: says of blanked sectors that it can’t tell', async () => {
        const blanked = wholeDisc();
        for (const s of blanked.slice(40, 45)) s.fill(0, 16);
        const { last } = await said(image(blanked));
        expect(last).toContain('7 sectors are blank');
    });

    it('TEMPLATE-26: says of sound and video without a checksum that it can’t tell', async () => {
        const disc = wholeDisc();
        const s = at(disc, 40);
        s.writeUInt8(0x64, 18);
        writeSum(s, 'form2', 0);
        const { code, last } = await said(image(disc));
        expect(code).toBe(0);
        expect(last).toContain('1 video or sound sectors carry no checksum');
    });

    it('TEMPLATE-26: puts missing blank closing sectors back for the sums to look up', async () => {
        const { code, text, last } = await said(image(wholeDisc().slice(0, 63)));
        expect(code).toBe(0);
        expect(last).toContain(
            'it is 1 sectors short of the 64 the disc states. It ends in blank sectors and no file lies past its end, so the missing ones may be blank too; the sums to look up take them as blank',
        );
        expect(text).toContain(
            `to look up, with the standard repair codes: ${sha1(Buffer.concat(wholeDisc()))}`,
        );
        const cut = await said(image(wholeDisc().slice(0, 61)));
        expect(cut.code).toBe(1);
        expect((await said(image(wholeDisc({ stated: 215 })))).code).toBe(1);
    });

    it('TEMPLATE-26: gives a silent sound track’s lead-in as a likely reason, not a fact', async () => {
        const silent = Array.from({ length: 100 }, () => Buffer.alloc(SECTOR));
        const track = await said(image([...wholeDisc({ stated: 314 }), ...silent]));
        expect(track.code).toBe(1);
        expect(track.text).not.toContain('WRONG');
        expect(track.text).toContain(
            'NOT CHECKED: it is 150 sectors short of the 314 the disc states',
        );
        expect(track.text).toContain(
            'a likely reason is a silent sound track whose two-second lead-in the rip left out',
        );
        const other = await said(image([...wholeDisc({ stated: 313 }), ...silent]));
        expect(other.text).toContain('NOT CHECKED: it is 149 sectors short of the 313');
        expect(other.text).not.toContain('likely reason');
    });

    it('TEMPLATE-26: a sector that lost its header is in every sum, as the file holds it', async () => {
        const disc = wholeDisc();
        at(disc, 40).fill(9, 0, 12);
        const { text } = await said(image(disc));
        const own = sha1(Buffer.concat(disc));
        expect(text).toContain(`sha1 of this copy: ${own}`);
        expect(text).toContain(`to look up, with the standard repair codes: ${own}`);
    });

    it('TEMPLATE-26: tells the copy’s own sha1 from the ones to look up', async () => {
        const disc = [...wholeDisc(), Buffer.alloc(SECTOR, 3)];
        const { code, text, last } = await said(image(disc));
        expect(code).toBe(0);
        expect(text).toContain(`sha1 of this copy, the one to pin: ${sha1(Buffer.concat(disc))}`);
        expect(text).toContain(
            `to look up, the data track as it is: ${sha1(Buffer.concat(disc.slice(0, 64)))}`,
        );
        expect(last).toContain('1 sectors after the data');
    });

    it('TEMPLATE-26: says that sound tracks in other files weren’t looked at', async () => {
        image(wholeDisc({ stated: 200 }));
        const cue =
            'FILE "game.bin" BINARY\n  TRACK 01 MODE2/2352\n    INDEX 01 00:00:00\nFILE "two.bin" BINARY\n  TRACK 02 AUDIO\n    INDEX 01 00:00:00\n';
        const { code, last } = await said(written(Buffer.from(cue), 'game.cue'));
        expect(code).toBe(0);
        expect(last).toContain('the sound tracks in 1 other files');
        expect(last).toContain("its length wasn't held to the size the disc states");
    });

    it('TEMPLATE-26: calls a copy the one to pin only when it passes', async () => {
        const { text } = await said(image(wholeDisc().slice(0, 40)));
        expect(text).toMatch(/^sha1 of this copy: [0-9a-f]{40}$/m);
        expect(text).not.toContain('to pin');
    });

    it('TEMPLATE-26: says plainly that a 2048-byte image can’t be checked', async () => {
        const { code, text } = await said(written(fakePsxImage({ sectors: 'iso' }).image, 'g.iso'));
        expect(code).toBe(1);
        expect(text).toContain('NOT CHECKED: a 2048-byte image leaves out the checksums');
        expect(text).not.toContain('WRONG');
    });
});

describe('drive disc-check on a GameCube disc', () => {
    it('TEMPLATE-26: gives the image’s sha1, and claims no more than it looked at', async () => {
        const file = written(gameCube(), 'game.gcm');
        fs.truncateSync(file, 1_459_978_240);
        const { code, text, last } = await said(file);
        expect(code).toBe(0);
        const hash = createHash('sha1');
        const rest = Buffer.alloc(1 << 20);
        hash.update(gameCube());
        for (let left = 1_459_978_240 - gameCube().length; left > 0; left -= rest.length)
            hash.update(left < rest.length ? rest.subarray(0, left) : rest);
        expect(text).toContain(`sha1 of this copy, the one to pin: ${hash.digest('hex')}`);
        expect(last).toMatch(/^checked: the size, and where each file starts and ends\./);
        expect(last).toContain('carry no checksum');
    }, 60_000);
});

describe('drive disc-check', () => {
    it('TEMPLATE-26: names no path or file of an image that can’t be opened', async () => {
        const file = image(wholeDisc(), 'My Game.bin');
        const refused = Object.assign(new Error(`EACCES: open '${file}'`), {
            code: 'EACCES',
            syscall: 'open',
        });
        vi.spyOn(fs, 'openSync').mockImplementation(() => {
            throw refused;
        });
        const failure = await said(file).then(
            () => null,
            (e: unknown) => e,
        );
        expect(failure).toBeInstanceOf(Error);
        expect(inspect(failure)).not.toContain('My Game');
        expect(String(failure)).toContain('EACCES');
    });

    it('TEMPLATE-26: names no file that isn’t a game', async () => {
        const notes = written(Buffer.from('x'), 'My Notes.txt');
        await expect(said(notes)).rejects.toThrow(/^the disc isn't one drive can read$/);
    });
});
