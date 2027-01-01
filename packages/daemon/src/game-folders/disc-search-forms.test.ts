import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discMessage, type PluginManifest } from '@mabelguide/sdk';
import type { ConsoleImage, Platform } from '@mabelguide/sources';
import type { PinnedSource } from '../config/build-pins.js';
import { DiscSearch, discStatusOf } from './disc-search.js';
import { gameFolderRoots, type PcGameFolders } from './game-folders.js';

/*
 * A disc in a form Mabel can't read, and a disc of another region (docs/specs/windows-installer.md,
 * DISC-23, DISC-24), on a made-up home folder like disc-search.test.ts.
 */

const BUILD = 'SLUS-00001.11111111';
const EUROPE = 'SLES-00001.22222222';

type Game = PluginManifest['games'][number];

let home: string;
let identified: string[];

/* a disc's data track holds `DISC:<build id>`; the serial is the build id's first part */
const fakeConsole: Platform = {
    id: 'fake',
    label: 'Fake console',
    identify: args => {
        const [file] = args;
        if (file === undefined) return null;
        identified.push(file);
        /* a cue is its data track, as the real platform reads it */
        const track = file.toLowerCase().endsWith('.cue')
            ? path.join(
                  path.dirname(file),
                  /FILE "([^"]*)"/.exec(fs.readFileSync(file, 'utf8'))?.[1] ?? '',
              )
            : file;
        const text = fs.readFileSync(track, 'utf8');
        if (!text.startsWith('DISC:')) return null;
        const buildId = text.slice(5).split(' ')[0] ?? '';
        const [serial] = buildId.split('.');
        return {
            buildId,
            path: track,
            discSerial: text.includes('NOSERIAL') ? undefined : serial,
            unverifiedRevision: (verified: readonly string[]) =>
                verified.some(v => v.startsWith(`${serial}.`)) ? `${serial} not verified` : null,
        } as unknown as ConsoleImage;
    },
};

const game = (extra: Record<string, unknown> = {}): Game =>
    ({
        id: 'g',
        title: 'Title of g',
        inputs: [{ label: 'g', folders: ['~/Games/PSX'], extensions: ['.bin', '.cue'] }],
        ...extra,
    }) as unknown as Game;

const withRegions = game({
    region: 'US',
    otherRegions: [{ region: 'Europe', serials: ['SLES-00001'] }],
});

const reader = {
    gameId: 'g',
    supportedBuildIds: new Map([[BUILD, {}]]),
} as unknown as PinnedSource;

function write(rel: string, text: string): string {
    const file = path.join(home, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return file;
}

function look(g: Game, more: Game[] = []) {
    const pc: PcGameFolders = gameFolderRoots(home, () => {});
    const result = new DiscSearch({ platforms: [fakeConsole], log: () => {} }).look(
        [g, ...more],
        [reader, ...more.map(m => ({ ...reader, gameId: m.id }))],
        pc,
    );
    return { result, message: discMessage(discStatusOf(result, pc)) };
}

beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-forms-')));
    identified = [];
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

describe('DISC-23: a disc in a form Mabel can’t read', () => {
    it('is named for what it is, beside the didn’t-find sentence, and never opened', () => {
        const file = write('Games/PSX/Game.chd', 'not a disc Mabel opens');
        const { result, message } = look(game());
        expect(result).toMatchObject({
            kind: 'none',
            notRead: [{ name: 'Game.chd', why: 'other-form', form: '.chd' }],
        });
        expect(message).toContain('Game.chd: this is a .chd. Mabel reads .cue and .bin files.');
        expect(message).toContain("Mabel didn't find a game disc.");
        expect(identified).not.toContain(file);
    });

    it('goes by the file’s last extension, in any case; a name that only contains one is no form', () => {
        write('Games/PSX/Shout.CHD', 'x');
        write('Games/PSX/chd.txt', 'x');
        write('Games/PSX/Game.chd.bak', 'x');
        const { result } = look(game());
        expect(result).toMatchObject({
            notRead: [{ name: 'Shout.CHD', why: 'other-form', form: '.chd' }],
        });
    });

    it('says nothing when a readable disc is found: that one is read', () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        write('Games/PSX/Other.chd', 'x');
        expect(look(game()).result).toMatchObject({ kind: 'found' });
    });

    it('is looked for only in the game’s folders', () => {
        write('Elsewhere/Game.chd', 'x');
        expect(look(game()).result).toMatchObject({ kind: 'none', notRead: [] });
    });
});

describe('DISC-24: a disc of another region', () => {
    it('says so from the plugin’s list of serials, with the region Mabel reads', () => {
        write('Games/PSX/Euro.bin', `DISC:${EUROPE}`);
        const { result, message } = look(withRegions);
        expect(result).toMatchObject({
            kind: 'none',
            notRead: [{ name: 'Euro.bin', why: 'other-region', region: 'Europe', reads: 'US' }],
        });
        expect(message).toContain('Euro.bin: this is the European disc. Mabel reads the US one.');
    });

    it('says nothing for a serial the plugin doesn’t list, or when the plugin lists none', () => {
        write('Games/PSX/Unknown.bin', 'DISC:SLES-99999.33333333');
        expect(look(withRegions).result).toMatchObject({ notRead: [] });
        write('Games/PSX/Euro.bin', `DISC:${EUROPE}`);
        expect(look(game()).result).toMatchObject({ notRead: [] });
    });

    it('is never guessed: a disc whose platform gives no serial says nothing, whatever it is named', () => {
        write('Games/PSX/SLES-00001.bin', `DISC:${EUROPE} NOSERIAL`);
        expect(look(withRegions).result).toMatchObject({ notRead: [] });
    });
});

describe('DISC-27: each file is named once, and only a few are named', () => {
    const second = (id: string): Game => ({ ...game(), id, title: id });

    it('a file in a folder two games share is named once', () => {
        write('Games/PSX/Game.chd', 'x');
        const { result } = look(game(), [second('h'), second('i')]);
        if (result.kind !== 'none') throw new Error('expected none');
        expect(result.notRead).toMatchObject([{ name: 'Game.chd' }]);
    });

    it('a cue and its track are one disc', () => {
        write('Games/PSX/Euro.bin', `DISC:${EUROPE}`);
        write('Games/PSX/Euro.cue', 'FILE "Euro.bin" BINARY\n  TRACK 01 MODE2/2352\n');
        const { result, message } = look(withRegions);
        if (result.kind !== 'none') throw new Error('expected none');
        expect(result.notRead).toHaveLength(1);
        expect(message.match(/European disc/g)).toHaveLength(1);
    });

    it('a region disc two games look for is named once', () => {
        write('Games/PSX/Euro.bin', `DISC:${EUROPE}`);
        const other = { ...withRegions, id: 'h', title: 'h' };
        const { result } = look(withRegions, [other]);
        if (result.kind !== 'none') throw new Error('expected none');
        expect(result.notRead).toHaveLength(1);
    });

    it('names a few and counts the rest', () => {
        for (let i = 0; i < 10; i++) write(`Games/PSX/G${i}.chd`, 'x');
        const { result, message } = look(game());
        if (result.kind !== 'none') throw new Error('expected none');
        const status = discStatusOf(
            result,
            gameFolderRoots(home, () => {}),
        );
        if (status.kind !== 'none') throw new Error('expected none');
        expect(status.otherForms.length).toBeLessThan(10);
        expect(status.notNamed).toBe(10 - status.otherForms.length);
        expect(message).toContain(`${status.notNamed} more`);
    });
});

describe('DISC-28: other forms never keep a readable disc from being found', () => {
    it('a readable disc beside 4097 files of an unread form is found', () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        for (let i = 0; i < 4097; i++) write(`Games/PSX/x${i}.chd`, '');
        expect(look(game()).result).toMatchObject({ kind: 'found' });
    });

    /* what one search looks at on the disk: the files stat'ed, and how often the folder is listed */
    function disk(): { seen: string[]; listings: number; restore: () => void } {
        const seen: string[] = [];
        const out = { seen, listings: 0, restore: () => {} };
        const stat = fs.statSync;
        const readdir = fs.readdirSync;
        const spy = vi.spyOn(fs, 'statSync').mockImplementation((p: fs.PathLike, o?: object) => {
            seen.push(String(p));
            return stat(p, o as never);
        });
        const spyDir = vi.spyOn(fs, 'readdirSync').mockImplementation(((
            p: fs.PathLike,
            o?: object,
        ) => {
            if (String(p) === path.join(home, 'Games/PSX')) out.listings++;
            return readdir(p, o as never);
        }) as typeof fs.readdirSync);
        out.restore = () => {
            spy.mockRestore();
            spyDir.mockRestore();
        };
        return out;
    }

    it('a readable disc beside a .chd is found without looking at the .chd, or listing the folder again for it', () => {
        write('Games/PSX/Game.bin', `DISC:${BUILD}`);
        const chd = write('Games/PSX/Other.chd', 'x');
        const beside = disk();
        try {
            expect(look(game()).result).toMatchObject({ kind: 'found' });
        } finally {
            beside.restore();
        }
        expect(beside.seen).not.toContain(chd);
        /* once for the folder rule's look, once for the readable files: none for the forms */
        expect(beside.listings).toBe(2);
    });

    it('with no readable disc, 4097 unread forms are still named', () => {
        for (let i = 0; i < 4097; i++) write(`Games/PSX/x${i}.chd`, '');
        const { result } = look(game());
        if (result.kind !== 'none') throw new Error('expected none');
        expect(result.notRead.length).toBeGreaterThan(0);
        expect(result.notRead.every(n => n.why === 'other-form')).toBe(true);
    });
});

describe('DISC-23: the forms Mabel reads are the game’s own', () => {
    it('a game whose input declares .iso is told .iso', () => {
        write('Games/GC/Game.rvz', 'x');
        const gc = game({
            inputs: [{ label: 'g', folders: ['~/Games/GC'], extensions: ['.iso'] }],
        });
        const { result, message } = look(gc);
        if (result.kind !== 'none') throw new Error('expected none');
        expect(message).toContain('Game.rvz: this is a .rvz. Mabel reads .iso files.');
        expect(message).not.toContain('.cue');
    });

    it('a GameCube-like and a PlayStation-like game loaded together: each file is told its own folder’s types', () => {
        write('Games/GC/Game.rvz', 'x');
        write('Games/PSX/Disc.chd', 'x');
        const gc = game({
            id: 'gc',
            inputs: [{ label: 'gc', folders: ['~/Games/GC'], extensions: ['.iso'] }],
        });
        const { message } = look(game(), [gc]);
        expect(message).toContain('Game.rvz: this is a .rvz. Mabel reads .iso files.');
        expect(message).toContain('Disc.chd: this is a .chd. Mabel reads .cue and .bin files.');
    });

    it('two games that look in one folder merge their types for its files', () => {
        write('Games/Both/Game.rvz', 'x');
        const a = game({
            id: 'g',
            inputs: [{ label: 'a', folders: ['~/Games/Both'], extensions: ['.iso'] }],
        });
        const b = game({
            id: 'b',
            inputs: [{ label: 'b', folders: ['~/Games/Both'], extensions: ['.cue', '.bin'] }],
        });
        const { message } = look(a, [b]);
        expect(message).toContain(
            'Game.rvz: this is a .rvz. Mabel reads .cue, .bin and .iso files.',
        );
    });
});
