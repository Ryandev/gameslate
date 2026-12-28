import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { guardNotNull, PluginManifestSchema, type PluginManifest } from '@gameslate/sdk';
import { agreedLines, askableFolder, gameFolderChoices, jobInputsFor } from './agreed-folders.js';
import { gameFolderRoots } from './game-folders.js';
import { RunningFolders } from './running-folders.js';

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
        expect(record).toEqual({ agreed: {}, declined: {}, files: {} });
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
