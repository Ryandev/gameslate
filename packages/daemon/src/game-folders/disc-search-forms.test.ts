import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
        const text = fs.readFileSync(file, 'utf8');
        if (!text.startsWith('DISC:')) return null;
        const buildId = text.slice(5).split(' ')[0] ?? '';
        const [serial] = buildId.split('.');
        return {
            buildId,
            path: file,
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

function look(g: Game) {
    const pc: PcGameFolders = gameFolderRoots(home, () => {});
    const result = new DiscSearch({ platforms: [fakeConsole], log: () => {} }).look(
        [g],
        [reader],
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
