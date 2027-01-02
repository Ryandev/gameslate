import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GameState } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MabelDaemon } from '../server.js';
import { emptyPluginControl } from '../testing/plugin-control.js';
import { MAPS_WATCH_MS } from './maps-watch.js';

/* The daemon with a game live, and files written beside it as `extract-assets` writes them. */

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'field',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    counters: {},
};

describe('maps another process builds (MAP-663)', () => {
    let tmp = '';
    let daemon: MabelDaemon;
    let told: string[] = [];

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-maps-watch-'));
        daemon = new MabelDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            localAssetsDir: path.join(tmp, 'local-assets'),
            ipcSocketPath: path.join(tmp, 's.sock'),
            network: { saved: false, fixed: false },
        });
        told = [];
        vi.spyOn(daemon, 'broadcast').mockImplementation(msg => {
            if (msg.type === 'assets:updated') told.push(msg.gameId);
        });
        await daemon.start();
    });
    afterEach(async () => {
        await daemon.stop();
        vi.useRealTimers();
        fs.rmSync(tmp, { recursive: true, force: true });
    });

    const write = (gameId: string, file: string, text: string) => {
        const dir = path.join(tmp, 'local-assets', gameId);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, file), text);
    };
    const look = () => vi.advanceTimersByTime(MAPS_WATCH_MS);

    it('MAP-663: every screen hears of each part the command builds, of its end and of maps taken away', () => {
        daemon.ingestGameState('g', 2, ['location'], state);
        look();
        look();
        expect(told).toEqual([]);
        write('g', 'manifest.json', '{"locations":{"a":1}}');
        look();
        expect(told).toEqual(['g']);
        write('g', 'manifest.json', '{"locations":{"a":1,"b":2}}');
        look();
        expect(told).toHaveLength(2);
        write('g', '.last-build.json', '{}');
        look();
        look();
        expect(told).toHaveLength(3);
        fs.rmSync(path.join(tmp, 'local-assets/g'), { recursive: true });
        look();
        look();
        expect(told).toHaveLength(4);
    });

    it('MAP-663: what its own build announced is not said again', () => {
        daemon.ingestGameState('g', 2, ['location'], state);
        look();
        write('g', 'manifest.json', '{}');
        daemon.announceAssetsUpdated('g');
        look();
        expect(told).toEqual(['g']);
    });

    it('MAP-663: maps built, or taken away, while the game was stopped are told when it is started again', () => {
        daemon.ingestGameState('g', 2, ['location'], state);
        look();
        daemon.ingestGameStopped('g');
        look();
        write('g', 'manifest.json', '{}');
        look();
        expect(told).toEqual([]);
        daemon.ingestGameState('g', 2, ['location'], state);
        look();
        look();
        expect(told).toEqual(['g']);
        /* a stop with nothing written says nothing */
        daemon.ingestGameStopped('g');
        look();
        daemon.ingestGameState('g', 2, ['location'], state);
        look();
        expect(told).toHaveLength(1);
    });

    it('MAP-663: while its own build of the game runs, only that build tells; what it left untold is told after it', () => {
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        let building = 'g';
        vi.spyOn(control, 'isBuilding').mockImplementation(gameId => gameId === building);
        daemon.setPluginControl(control);
        daemon.ingestGameState('g', 2, ['location'], state);
        building = '';
        look();
        building = 'g';
        write('g', 'manifest.json', '{}');
        look();
        expect(told).toEqual([]);
        daemon.announceAssetsUpdated('g');
        write('g', '.last-build.json', '{}');
        look();
        expect(told).toHaveLength(1);
        building = '';
        look();
        look();
        expect(told).toHaveLength(2);
    });

    it("MAP-663: another game's maps, and those there before the game started, are no news", () => {
        write('g', 'manifest.json', '{}');
        look();
        daemon.ingestGameState('g', 2, ['location'], state);
        look();
        write('h', 'manifest.json', '{}');
        look();
        expect(told).toEqual([]);
    });

    it('MAP-663: a daemon that stopped looks no more', async () => {
        daemon.ingestGameState('g', 2, ['location'], state);
        look();
        await daemon.stop();
        write('g', 'manifest.json', '{}');
        look();
        expect(told).toEqual([]);
        await daemon.start();
    });
});
