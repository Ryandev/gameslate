import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GameState } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildOnLaunch } from './plugins/launch-build.js';
import { GameSlateDaemon } from './server.js';
import { emptyPluginControl } from './testing/plugin-control.js';

vi.mock('./plugins/launch-build.js', () => ({ buildOnLaunch: vi.fn(() => Promise.resolve()) }));

/* MAP-80: the daemon says when a game's state first arrives, once per run of the game. */

const state = (locationId: string): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId,
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
});

let tmp = '';
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('MAP-80: a game seen', () => {
    it('is told once when its state first arrives, not for each place or sample after', () => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-seen-'));
        const daemon = new GameSlateDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
        });
        const seen = () => vi.mocked(buildOnLaunch).mock.calls.map(c => c[1]);
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        daemon.setPluginControl(control);
        daemon.ingestGameState('g', 2, ['location'], state('here'));
        expect(seen()).toEqual(['g']);
        daemon.ingestGameState('g', 2, ['location'], state('here'));
        daemon.ingestGameState('g', 2, ['location'], state('there'));
        expect(seen()).toEqual(['g']);
    });

    it('MAP-332: tells the control of each place entered after the first, not of the first or of a repeat', () => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-seen-'));
        const daemon = new GameSlateDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
        });
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        const entered = vi.spyOn(control, 'placeEntered');
        daemon.setPluginControl(control);
        daemon.ingestGameState('g', 2, ['location'], state('here'));
        daemon.ingestGameState('g', 2, ['location'], state('here'));
        expect(entered).not.toHaveBeenCalled();
        daemon.ingestGameState('g', 2, ['location'], state('there'));
        expect(entered.mock.calls).toEqual([['g', 'there']]);
    });

    it('MAP-464: tells the control which game stopped', () => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-seen-'));
        const daemon = new GameSlateDaemon({
            port: 0,
            webDistDir: tmp,
            configDir: tmp,
            ipcSocketPath: null,
            network: { saved: false, fixed: false },
        });
        const control = emptyPluginControl(tmp, undefined, daemon.consent);
        const stopped = vi.spyOn(control, 'gameStopped');
        daemon.setPluginControl(control);
        daemon.ingestGameStopped('g');
        expect(stopped.mock.calls).toEqual([['g']]);
    });
});
