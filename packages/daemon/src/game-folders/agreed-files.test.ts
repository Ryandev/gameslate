import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guard, guardNotNull, PluginManifestSchema, type PluginManifest } from '@mabelguide/sdk';
import { PRODUCT_NAME } from '../brand.js';
import { agreedLines, askableFolder, gameFolderChoices, jobInputsFor } from './agreed-folders.js';
import { lookAtFolders } from './folder-checks.js';
import { gameFolderRoots } from './game-folders.js';
import { NOT_THE_OFFER, RunningFolders } from './running-folders.js';

/* what a yes to a folder covers (GAMEDIR-45..47, #913) */

type Game = PluginManifest['games'][number];
type Pc = ReturnType<typeof runFrom>;

let home = '';
let configDir = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-agreed-files-')));
    configDir = path.join(home, 'cfg');
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

const owner = { pluginId: 'demo', paired: true };
const touch = (...files: string[]) => {
    for (const f of files) {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, 'x');
    }
};

/* a manifest holding games, each with the files it declares in one location */
function manifestOf(games: Record<string, string[]>): PluginManifest {
    return PluginManifestSchema.parse({
        id: 'demo',
        name: 'Demo plugin',
        version: '1.0.0',
        sdkApi: 3,
        minSdk: '0.15.0',
        testedWith: ['1.0.0'],
        code: { file: 'live.js', sha256: 'a'.repeat(64) },
        assets: { file: 'assets.js', sha256: 'a'.repeat(64) },
        games: Object.entries(games).map(([id, files]) => ({
            id,
            title: `Game ${id}`,
            dataFolderEnv: 'SHIP_HOME',
            inputs: [{ label: 'Place', folders: [`~/Games/${id}`], files }],
        })),
    });
}

function gameIn(manifest: PluginManifest, id: string): Game {
    const game = manifest.games.find(g => g.id === id);
    guardNotNull(game, `no game ${id}`);
    return game;
}

/* a folder holding the files of two games */
function dataFolder(): string {
    const data = path.join(home, 'Apps', 'data');
    touch(path.join(data, 'a.bin'), path.join(data, 'b.bin'));
    return data;
}

/* the PC with the game found running, its data variable naming `data`: each call is a fresh start
 * of the daemon over the same record, as after an update */
function runFrom(game: Game, data: string) {
    const running = new RunningFolders(
        configDir,
        () => {},
        () => ({ exePath: () => '/usr/bin/x', environment: () => `SHIP_HOME=${data}\0` }),
    );
    running.seen(game, 1);
    return { running, pc: () => gameFolderRoots(home, () => {}, undefined, running) };
}

const offerFor = (r: Pc, game: Game) =>
    r.running.offer({ pluginId: 'demo', game }, r.pc(), askableFolder(game, r.pc()));

function answer(r: Pc, game: Game, use: boolean): string | null {
    const offered = offerFor(r, game);
    if (offered.kind !== 'offer') return 'nothing was offered';
    return r.running.answer(
        { pluginId: 'demo', game },
        { id: offered.found.id, use },
        r.pc(),
        askableFolder(game, r.pc()),
    );
}

/* what a build of the game reads from the folder the player agreed to, as the names of its files */
function readNames(r: Pc, game: Game): string[] | string {
    const [source] = gameFolderChoices(game, r.pc(), owner).sources;
    if (!source) return 'not offered';
    const read = jobInputsFor(game, source.folder, r.pc(), 'demo');
    return typeof read === 'string' ? read : read.inputs.map(f => path.basename(f)).sort();
}

/* the game agreed to for `a.bin`, then an update that also declares `b.bin` */
function agreedThenUpdated() {
    const data = dataFolder();
    const before = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
    expect(answer(runFrom(before, data), before, true)).toBeNull();
    const grown = manifestOf({ g: ['a.bin', 'b.bin'] });
    const after = gameIn(grown, 'g');
    return { data, before, grown, after, updated: runFrom(after, data) };
}

describe('GAMEDIR-45, 46: a yes covers the files shown with it', () => {
    it('GAMEDIR-45: a file an update declares is not read from the folder agreed before it', () => {
        const { after, updated } = agreedThenUpdated();
        expect(readNames(updated, after)).toEqual(['a.bin']);
    });

    it('GAMEDIR-45: the agreed folder reads what was shown when the game is unchanged', () => {
        const data = dataFolder();
        const game = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        answer(runFrom(game, data), game, true);
        const again = runFrom(game, data);
        expect(readNames(again, game)).toEqual(['a.bin']);
        expect(offerFor(again, game).kind).toBe('none');
    });

    it('GAMEDIR-45: the file review names the files agreed for, not the ones an update added', () => {
        const { grown, updated } = agreedThenUpdated();
        const files = { lines: [], grants: [], accepted: true, problem: null };
        const said = agreedLines(files, grown, updated.pc(), { paired: true })
            .lines.map(l => l.files)
            .join(' | ');
        expect(said).toContain('a.bin');
        expect(said).not.toContain('b.bin');
    });

    it('GAMEDIR-46: the folder is offered again with every file when the game declares more', () => {
        const { after, updated } = agreedThenUpdated();
        expect(offerFor(updated, after).kind).toBe('offer');
        const found = gameFolderChoices(after, updated.pc(), owner).found;
        expect(found?.lines.map(l => l.files).join(' | ')).toMatch(/a\.bin.*b\.bin/);
    });

    it('GAMEDIR-46: a yes to the offer that came back reads every file, and is not asked again', () => {
        const { after, updated } = agreedThenUpdated();
        expect(answer(updated, after, true)).toBeNull();
        expect(readNames(updated, after)).toEqual(['a.bin', 'b.bin']);
        expect(offerFor(updated, after).kind).toBe('none');
    });

    it('GAMEDIR-46: a no to the offer that came back keeps the old read and is not asked again', () => {
        const { after, updated } = agreedThenUpdated();
        expect(answer(updated, after, false)).toBeNull();
        expect(readNames(updated, after)).toEqual(['a.bin']);
        expect(offerFor(updated, after).kind).toBe('none');
    });

    it('GAMEDIR-46: a record made before files were kept reads nothing and is offered again', () => {
        const data = dataFolder();
        const game = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        fs.mkdirSync(configDir, { recursive: true });
        fs.writeFileSync(
            path.join(configDir, 'game-folders.json'),
            JSON.stringify({ agreed: { 'demo/g': [data] }, declined: {} }),
        );
        const r = runFrom(game, data);
        expect(readNames(r, game)).toEqual('not offered');
        expect(offerFor(r, game).kind).toBe('offer');
    });
});

describe('GAMEDIR-45: what is forgotten with an agreement', () => {
    it('GAMEDIR-45: forgetting a plugin drops the files its agreements kept', () => {
        const { updated } = agreedThenUpdated();
        updated.running.forgetPlugin('demo');
        const record: unknown = JSON.parse(
            fs.readFileSync(path.join(configDir, 'game-folders.json'), 'utf8'),
        );
        expect(record).toEqual({ agreed: {}, declined: {}, files: {}, declinedFiles: {} });
    });
});

describe('GAMEDIR-47: an agreement is for one game', () => {
    it('GAMEDIR-47: a second game of the plugin reads nothing from the folder the first was agreed for', () => {
        const data = dataFolder();
        const manifest = manifestOf({ g: ['a.bin'], h: ['b.bin'] });
        const first = gameIn(manifest, 'g');
        const second = gameIn(manifest, 'h');
        answer(runFrom(first, data), first, true);

        const both = runFrom(second, data);
        expect(readNames(both, first)).toEqual(['a.bin']);
        expect(readNames(both, second)).toEqual('not offered');
        expect(offerFor(both, second).kind).toBe('offer');
        expect(answer(both, second, true)).toBeNull();
        expect(readNames(both, second)).toEqual(['b.bin']);
        expect(readNames(both, first)).toEqual(['a.bin']);
    });
});

describe('GAMEDIR-48: an answer is for the files the offer listed', () => {
    it('GAMEDIR-48: a yes to an offer made before an update declared more files is refused and records nothing', () => {
        const data = dataFolder();
        const before = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        const r = runFrom(before, data);
        const offered = offerFor(r, before);
        guard(offered.kind === 'offer', 'the first manifest offers the folder');
        /* the plugin was updated while the page held the offer: the daemon's find outlives it */
        const after = gameIn(manifestOf({ g: ['a.bin', 'b.bin'] }), 'g');
        const said = r.running.answer(
            { pluginId: 'demo', game: after },
            { id: offered.found.id, use: true },
            r.pc(),
            askableFolder(after, r.pc()),
        );
        expect(said).toBe(NOT_THE_OFFER);
        expect(r.running.agreed('demo', 'g')).toEqual([]);
        expect(r.running.agreedFiles('demo', 'g', data)).toEqual([]);
    });
});

/* the record an older build saved: the folder agreed, no files kept */
function oldRecord(data: string) {
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
        path.join(configDir, 'game-folders.json'),
        JSON.stringify({ agreed: { 'demo/g': [data] }, declined: {} }),
    );
}

describe('GAMEDIR-49: an older record asks for a yes again, in its own words', () => {
    it('GAMEDIR-49: with the game stopped it says the yes is needed, not that no files are there', () => {
        const data = dataFolder();
        const game = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        oldRecord(data);
        const r = runFrom(game, data);
        r.running.gone('g');
        const reasons = gameFolderChoices(game, r.pc(), owner).unoffered.map(u => u.reason);
        expect(reasons).toEqual([
            `${PRODUCT_NAME} needs your yes again for ~/Apps/data: start the game, then answer on its permissions page`,
        ]);
    });

    it('GAMEDIR-49: while the offer is up the folder is offered and the words are left out', () => {
        const data = dataFolder();
        const game = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        oldRecord(data);
        const choices = gameFolderChoices(game, runFrom(game, data).pc(), owner);
        expect(choices.found).not.toBeNull();
        expect(choices.unoffered.map(u => u.reason).join('\n')).not.toMatch(/yes again/);
    });

    it('GAMEDIR-49: a folder with its files recorded that has since lost them keeps the old words', () => {
        const data = dataFolder();
        const game = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        answer(runFrom(game, data), game, true);
        fs.rmSync(path.join(data, 'a.bin'));
        const r = runFrom(game, data);
        r.running.gone('g');
        const reasons = gameFolderChoices(game, r.pc(), owner).unoffered;
        expect(reasons.map(u => u.reason)).toEqual([
            expect.stringMatching(/holds none of the files/),
        ]);
    });
});

describe('GAMEDIR-53: a folder that holds only files an update added', () => {
    const reasonsAfter = (declared: string[]) => {
        const data = dataFolder();
        const before = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        expect(answer(runFrom(before, data), before, true)).toBeNull();
        fs.rmSync(path.join(data, 'a.bin'));
        const after = gameIn(manifestOf({ g: declared }), 'g');
        const r = runFrom(after, data);
        const whileUp = gameFolderChoices(after, r.pc(), owner);
        r.running.gone('g');
        const stopped = gameFolderChoices(after, r.pc(), owner);
        return { whileUp, stopped: stopped.unoffered.map(u => u.reason) };
    };

    it('GAMEDIR-53: it needs the yes again, and is never said to hold none of the files', () => {
        const { whileUp, stopped } = reasonsAfter(['a.bin', 'b.bin']);
        expect(stopped).toEqual([
            `${PRODUCT_NAME} needs your yes again for ~/Apps/data: start the game, then answer on its permissions page`,
        ]);
        /* the offer is the question itself */
        expect(whileUp.found?.folder).toBe('~/Apps/data');
        expect(whileUp.unoffered.map(u => u.reason).join()).not.toMatch(/yes again|holds none/);
    });

    it('GAMEDIR-53: one that holds none of the new files either is said to hold none', () => {
        expect(reasonsAfter(['a.bin', 'c.bin']).stopped).toEqual([
            expect.stringMatching(/holds none of the files/),
        ]);
    });
});

describe('FILES-40: one folder with two names is listed once, as read', () => {
    it('FILES-40: a folder agreed to that a manifest folder leads to', () => {
        const real = path.join(home, 'Games', 'real');
        touch(path.join(real, 'a.bin'));
        const game = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        expect(answer(runFrom(game, real), game, true)).toBeNull();
        const listed = () => {
            const { choices, places } = lookAtFolders(game, runFrom(game, real).pc(), owner);
            return {
                sources: choices.sources.map(s => s.shown ?? s.folder),
                unoffered: choices.unoffered,
                places: places.map(p => [p.shown ?? p.folder, p.here, p.unused]),
            };
        };
        expect(listed()).toEqual({
            sources: ['~/Games/real'],
            unoffered: [],
            places: [
                ['~/Games/g', false, undefined],
                ['~/Games/real', true, undefined],
            ],
        });
        fs.symlinkSync(real, path.join(home, 'Games', 'g'));
        expect(listed()).toEqual({
            sources: ['~/Games/g'],
            unoffered: [],
            places: [['~/Games/g', true, undefined]],
        });
        /* emptied, it is still the manifest's folder: nothing is said of a second one */
        fs.rmSync(path.join(real, 'a.bin'));
        expect(listed().unoffered).toEqual([]);
    });
});

describe('FILES-40: a folder read under one of its names is not said to be unread under another', () => {
    it('FILES-40: two manifest folders that lead to one place, read for different files', () => {
        const at = (...parts: string[]) => path.join(home, 'Games', ...parts);
        touch(at('disc', 'a.iso'), at('packs', 'b.zip'));
        fs.symlinkSync(at('disc'), at('link'));
        const location = (folders: string[], files: string[]) => ({ label: 'L', folders, files });
        const base = manifestOf({ g: ['a.bin'] });
        const inputs = [
            location(['~/Games/disc'], ['*.iso']),
            location(['~/Games/link', '~/Games/packs'], ['*.zip']),
        ];
        const games = base.games.map(g => ({ ...g, inputs }));
        const game = gameIn(PluginManifestSchema.parse({ ...base, games }), 'g');
        const pc = gameFolderRoots(home, () => {}, undefined, undefined);
        const { choices, places } = lookAtFolders(game, pc, owner);
        expect(choices.sources.map(s => s.folder)).toEqual(['~/Games/disc', '~/Games/packs']);
        expect(places.map(p => [p.folder, p.here, p.unused])).toEqual([
            ['~/Games/disc', true, undefined],
            ['~/Games/link', true, undefined],
            ['~/Games/packs', true, undefined],
        ]);
    });
});

describe('SETTINGS-712: the words that say the yes is needed are never a dead end', () => {
    it('SETTINGS-712: after a no to the renewed offer the folder says how to be asked again', () => {
        const data = dataFolder();
        const game = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        oldRecord(data);
        const r = runFrom(game, data);
        expect(answer(r, game, false)).toBeNull();
        r.running.gone('g');
        const reasons = gameFolderChoices(game, r.pc(), owner).unoffered.map(u => u.reason);
        expect(reasons).toEqual([
            `${PRODUCT_NAME} reads nothing from ~/Apps/data: you said no; Remove permissions on the game's page asks again`,
        ]);
    });

    it('SETTINGS-712: a folder the manifest itself offers is not said to need a yes', () => {
        /* the manifest's own folder for the game, agreed to as well by an older build */
        const data = path.join(home, 'Games', 'g');
        touch(path.join(data, 'a.bin'));
        const game = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        oldRecord(data);
        const r = runFrom(game, data);
        r.running.gone('g');
        const choices = gameFolderChoices(game, r.pc(), owner);
        expect(choices.sources).toHaveLength(1);
        expect(choices.unoffered).toEqual([]);
    });
});

describe('GAMEDIR-45: the record is read once for a listing, whatever the game declares', () => {
    it('GAMEDIR-45: a game with three locations reads the record as often as one with a single one', () => {
        const data = dataFolder();
        const one = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        answer(runFrom(one, data), one, true);
        const first = one.inputs[0];
        guardNotNull(first, 'the game has a location');
        const three = {
            ...one,
            inputs: [{ ...first, files: ['x.bin'] }, { ...first, files: ['y.bin'] }, first],
        };
        const reads = (game: Game): number => {
            const r = runFrom(game, data);
            const spy = vi.spyOn(r.running, 'agreedFiles');
            gameFolderChoices(game, r.pc(), owner);
            return spy.mock.calls.length;
        };
        expect(reads(one)).toBeGreaterThan(0);
        expect(reads(three)).toBe(reads(one));
    });
});

describe('GAMEDIR-51: an update that asks for less keeps the folder', () => {
    it.each([
        ['a narrower pattern', ['*.bin'], ['a.bin']],
        ['a change of case', ['A.BIN'], ['a.bin']],
    ])('GAMEDIR-51: %s is read and not asked again', (_name, recorded, declared) => {
        const data = dataFolder();
        const before = gameIn(manifestOf({ g: recorded }), 'g');
        expect(answer(runFrom(before, data), before, true)).toBeNull();
        const after = gameIn(manifestOf({ g: declared }), 'g');
        const updated = runFrom(after, data);
        expect(readNames(updated, after)).toEqual(['a.bin']);
        expect(offerFor(updated, after).kind).toBe('none');
    });

    it('GAMEDIR-51: a recorded pattern does not cover a file in a subfolder', () => {
        const data = dataFolder();
        touch(path.join(data, 'mods', 'a.bin'));
        const before = gameIn(manifestOf({ g: ['*.bin'] }), 'g');
        answer(runFrom(before, data), before, true);
        const after = gameIn(manifestOf({ g: ['mods/a.bin'] }), 'g');
        const updated = runFrom(after, data);
        expect(readNames(updated, after)).toEqual('not offered');
        expect(offerFor(updated, after).kind).toBe('offer');
    });
});

describe('GAMEDIR-52: a no is for the files it was answered for', () => {
    it('GAMEDIR-52: a no to a folder never agreed is asked again only when the files grow', () => {
        const data = dataFolder();
        const before = gameIn(manifestOf({ g: ['a.bin'] }), 'g');
        expect(answer(runFrom(before, data), before, false)).toBeNull();
        expect(offerFor(runFrom(before, data), before).kind).toBe('none');
        const grown = gameIn(manifestOf({ g: ['a.bin', 'b.bin'] }), 'g');
        expect(offerFor(runFrom(grown, data), grown).kind).toBe('offer');
    });

    it('GAMEDIR-52: a no to the growth is asked again when the files grow once more', () => {
        const { after, updated, data } = agreedThenUpdated();
        touch(path.join(data, 'c.bin'));
        expect(answer(updated, after, false)).toBeNull();
        expect(offerFor(runFrom(after, data), after).kind).toBe('none');
        const more = gameIn(manifestOf({ g: ['a.bin', 'b.bin', 'c.bin'] }), 'g');
        expect(offerFor(runFrom(more, data), more).kind).toBe('offer');
        expect(readNames(runFrom(more, data), more)).toEqual(['a.bin']);
    });
});

describe('FILES-41: a subfolder that is missing from a refused folder is not read when it appears', () => {
    const subOf = (game: Game, r: Pc) =>
        lookAtFolders(game, r.pc(), owner).places.find(p => p.sub === 'mods');
    const modded = () => gameIn(manifestOf({ g: ['a.bin', 'mods/*.zip'] }), 'g');
    const at = (...parts: string[]) => path.join(home, ...parts);

    it('FILES-41: a manifest’s folder that leads somewhere nothing may be read from, and one that is only empty', () => {
        const game = modded();
        fs.mkdirSync(at('Games', 'g'), { recursive: true });
        const r = runFrom(game, at('nowhere'));
        expect(subOf(game, r)).toMatchObject({ here: false });
        expect(subOf(game, r)).not.toHaveProperty('unused');
        fs.rmdirSync(at('Games', 'g'));
        fs.mkdirSync(at('Documents'));
        fs.symlinkSync(at('Documents'), at('Games', 'g'));
        expect(subOf(game, r)).toMatchObject({ here: false, unused: 'other' });
    });

    it('FILES-41: a folder that is not here itself is not refused: it may appear', () => {
        const game = modded();
        const r = runFrom(game, at('nowhere'));
        expect(subOf(game, r)).toMatchObject({ here: false });
        expect(subOf(game, r)).not.toHaveProperty('unused');
    });

    it.each(['Documents', 'Apps/other'])(
        'FILES-41: a folder agreed to, emptied, gone, and then a link to %s',
        to => {
            const game = modded();
            const data = at('Apps', 'data');
            touch(path.join(data, 'a.bin'));
            const r = runFrom(game, data);
            expect(answer(r, game, true)).toBeNull();
            const agreed = () =>
                lookAtFolders(game, r.pc(), owner).places.find(
                    p => p.folder.startsWith('@') && p.sub === 'mods',
                );
            expect(agreed()).not.toHaveProperty('unused');
            fs.rmSync(path.join(data, 'a.bin'));
            expect(agreed()).toMatchObject({ here: false });
            expect(agreed()).not.toHaveProperty('unused');
            fs.rmdirSync(data);
            expect(agreed()).toMatchObject({ here: false });
            expect(agreed()).not.toHaveProperty('unused');
            fs.mkdirSync(at(to));
            fs.symlinkSync(at(to), data);
            expect(agreed()).toMatchObject({ here: false, unused: 'other' });
        },
    );
});
