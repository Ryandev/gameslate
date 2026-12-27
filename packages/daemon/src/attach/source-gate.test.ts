import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import type { LoadedPlugins } from '../plugins/loader.js';
import { PluginSettings } from '../plugins/settings.js';
import { SourceGate } from './source-gate.js';

const GAMES = ['g1', 'g2', 'g3', 'g4'];
let dir = '';
const file = () => path.join(dir, 'plugins.json');

/* A loaded set of one plugin per game: only the fields the gate reads. */
function loadedOf(games: string[]): LoadedPlugins {
    return {
        sources: games.map(gameId => ({ gameId })),
        plugins: games.map(gameId => ({
            manifest: { id: `p-${gameId}`, games: [{ id: gameId }] },
        })),
    } as unknown as LoadedPlugins;
}
const gate = () =>
    new SourceGate(loadedOf(GAMES), new PluginSettings(dir, () => {}), {
        now: () => ({ kind: 'ok', games: new Set<string>(), folders: new Set<string>() }),
    });
const gameIds = (sources: PinnedSource[]) => sources.map(s => s.gameId);

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-source-gate-'));
});
afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

describe('SourceGate.switchedOn', () => {
    it('SETTINGS-177: a pass over every game reads plugins.json once', () => {
        const read = vi.spyOn(fs, 'readFileSync');
        expect(gameIds(gate().switchedOn())).toEqual(GAMES);
        expect(read.mock.calls.filter(([f]) => f === file())).toHaveLength(1);
    });

    it('SETTINGS-177: live() also takes one read of plugins.json for its whole pass', () => {
        const read = vi.spyOn(fs, 'readFileSync');
        gate().live();
        expect(read.mock.calls.filter(([f]) => f === file())).toHaveLength(1);
    });

    it('SETTINGS-177: a file changed in the middle of a pass is not seen until the next pass', () => {
        fs.writeFileSync(file(), '{"off":{"p-g1":["live"]}}');
        const real = fs.readFileSync;
        let changed = false;
        vi.spyOn(fs, 'readFileSync').mockImplementation((...args: Parameters<typeof real>) => {
            const text = real(...args);
            if (!changed && args[0] === file()) {
                changed = true;
                fs.writeFileSync(file(), '{nope');
            }
            return text;
        });
        const g = gate();
        expect(gameIds(g.switchedOn())).toEqual(['g2', 'g3', 'g4']);
        expect(g.switchedOn()).toEqual([]);
    });
});
