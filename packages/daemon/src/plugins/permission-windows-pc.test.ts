import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { osFor, startGivenOs } from '@gameslate/sources';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsentDesk } from '../attach/consent-desk.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';
import { permissionListing } from './permission-host.js';

/* SETTINGS-665 through the real caller (`permissionListing`, which the Permissions page's route
 * serves): which builds an Allow must cover depends on the PC the daemon runs on. */

const linux = osFor('linux');
let windows = false;
beforeAll(() => {
    startGivenOs({
        ...linux,
        get network() {
            return { ...linux.network, findsRunningGames: windows };
        },
    });
});

let home: string;
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-perm-win-'));
    vi.stubEnv('HOME', home);
});
afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(home, { recursive: true, force: true });
});

type Build = { id: string; name: string; kind?: 'program' | 'image' };

function statusWith(builds: readonly Build[], allowed: readonly string[]): string | undefined {
    const config = path.join(home, '.config');
    fs.mkdirSync(config, { recursive: true });
    fs.writeFileSync(
        path.join(config, 'reading-consents.json'),
        JSON.stringify({
            entries: [
                {
                    pluginId: 'demo',
                    gameId: 'g',
                    builds: [...allowed],
                    listed: builds.map(b => b.id),
                    answer: 'allow',
                },
            ],
        }),
    );
    const l = loaded();
    const only = l.plugins[0];
    if (only)
        l.plugins[0] = {
            ...only,
            manifest: {
                ...only.manifest,
                games: only.manifest.games.map(g => ({ ...g, builds: [...builds] })),
            },
        };
    const blocks = new ReadingBlocks(config, () => {});
    const consents = new ReadingConsents(config, () => {});
    const consent = new ConsentDesk({
        consents,
        blocks,
        plugins: () => l.plugins,
        pc: () => null,
        exePathOf: () => ({ kind: 'gone' }),
        log: () => {},
        say: () => {},
        readable: () => {},
        unreadable: () => {},
    });
    const control = new PluginControl({
        loaded: l,
        fileGrants: grantsFor(config, l),
        startAssetJob: () => {
            throw new Error('no asset job here');
        },
        downloads: { fileFor: () => Promise.reject(new Error('no downloads')) },
        blocks,
        consent,
        reading: () => ({ records: [], activeGame: null }),
        coreVersion: '2.0.0',
        entryFile: '/not-run-by-these-tests',
        localAssetsDir: path.join(home, 'local-assets'),
        onLiveSources: () => {},
        onAssetsUpdated: () => {},
        log: () => {},
        gameFolders: () => gameFolderRoots(home, () => {}),
        refreshFolders: () => Promise.resolve(),
    });
    return permissionListing(control).games[0]?.status;
}

const LINUX: Build = { id: 'b1', name: 'soh.elf', kind: 'program' };
const EXE: Build = { id: 'b2', name: 'soh.exe', kind: 'program' };
const IMAGE: Build = { id: 'b3', name: 'Game image', kind: 'image' };

describe('SETTINGS-665: a build that cannot run on this PC is nothing to answer', () => {
    it('a Windows PC: the .exe allowed, the Linux build unanswered, is Allowed', () => {
        windows = true;
        expect(statusWith([LINUX, EXE], ['b2'])).toBe('allowed');
    });

    it('a PC that is not Windows: the same answers are Partly allowed', () => {
        windows = false;
        expect(statusWith([LINUX, EXE], ['b2'])).toBe('partly-allowed');
    });

    it('a Windows PC still counts an image no answer holds', () => {
        windows = true;
        expect(statusWith([EXE, IMAGE], ['b2'])).toBe('partly-allowed');
    });
});
