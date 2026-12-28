import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { osFor, startGivenOs } from '@gameslate/sources';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { emulatorReadersAsk } from '../attach/consent-decision.js';
import { ConsentDesk } from '../attach/consent-desk.js';
import { ReadingBlocks } from '../attach/reading-blocks.js';
import { ReadingConsents } from '../attach/reading-consents.js';
import { gameFolderRoots } from '../game-folders/game-folders.js';
import { grantsFor, loaded } from '../testing/plugin-control.js';
import { PluginControl } from './control.js';
import { permissionListing } from './permission-host.js';

/* SETTINGS-667 through the real caller (`permissionListing`, which the Permissions page's route
 * serves): which builds an Allow must cover depends on the PC the daemon runs on. */

/* the one fact readerMayRead and the status share: whether an emulator reader can ask a question */
vi.mock('../attach/consent-decision.js', async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    emulatorReadersAsk: vi.fn(() => false),
}));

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

describe('SETTINGS-667: a build that cannot run on this PC is nothing to answer', () => {
    it('a Windows PC: the .exe allowed, the Linux build unanswered, is Allowed', () => {
        windows = true;
        expect(statusWith([LINUX, EXE], ['b2'])).toBe('allowed');
    });

    it('a PC that is not Windows: the same answers are Partly allowed', () => {
        windows = false;
        expect(statusWith([LINUX, EXE], ['b2'])).toBe('partly-allowed');
    });

    it('a Windows PC, the real Ship of Harkinian builds (two Linux programs and the console image) with its .exe allowed, is Allowed: no reader there can ask about the image', () => {
        windows = true;
        const real = JSON.parse(
            fs.readFileSync(
                path.join(
                    import.meta.dirname,
                    '../../../../tests/fixtures/plugin-manifests/shipofharkinian.json',
                ),
                'utf8',
            ),
        ) as { games: { id: string; builds: Build[] }[] };
        for (const game of real.games) {
            const exe: Build = { id: `${game.id}-exe`, name: 'soh.exe', kind: 'program' };
            expect(statusWith([...game.builds, exe], [exe.id]), game.id).toBe('allowed');
            expect(game.builds.some(b => b.kind === 'image')).toBe(true);
        }
    });

    it('a PC that is not Windows still counts an image no answer holds', () => {
        windows = false;
        expect(statusWith([EXE, IMAGE], ['b2'])).toBe('partly-allowed');
    });

    it('the day an emulator reader can ask on a Windows PC, the unanswered image counts again', () => {
        windows = true;
        vi.mocked(emulatorReadersAsk).mockReturnValue(true);
        try {
            expect(statusWith([EXE, IMAGE], ['b2'])).toBe('partly-allowed');
        } finally {
            vi.mocked(emulatorReadersAsk).mockReturnValue(false);
        }
    });

    it('a Windows PC: an image that was answered still needs no more, and an Allow for it counts', () => {
        windows = true;
        expect(statusWith([EXE, IMAGE], ['b2', 'b3'])).toBe('allowed');
    });
});

describe('SETTINGS-667: an Allow that covers none of the builds listed now is not Allowed', () => {
    it('an update replaced the allowed .exe by another: the new one is unanswered and nothing listed is covered', () => {
        windows = true;
        const replaced: Build = { id: 'b9', name: 'soh.exe', kind: 'program' };
        expect(statusWith([LINUX, replaced, IMAGE], ['b2'])).not.toBe('allowed');
    });

    it('with one listed build covered, the rest not counted, it is Allowed', () => {
        windows = true;
        expect(statusWith([LINUX, EXE, IMAGE], ['b2'])).toBe('allowed');
    });
});
