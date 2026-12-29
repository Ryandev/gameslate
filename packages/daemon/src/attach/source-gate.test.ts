import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import type { LoadedPlugins } from '../plugins/loader.js';
import type { ReadingBlocks } from './reading-blocks.js';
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

type Now = ReturnType<ReadingBlocks['now']>;
const none = new Set<string>();
const okWith = (liveOff: string[]): Now => ({
    kind: 'ok',
    games: none,
    folders: none,
    liveOff: new Set(liveOff),
    filesAgain: none,
    heldLive: none,
    heldAssets: none,
    noMaps: none,
});

/* the blocks as the gate sees them: each ask takes the next answer, and is counted */
function gateOver(answers: Now[]) {
    const asks = { count: 0 };
    const gate = new SourceGate(loadedOf(GAMES), {
        now: () => answers[Math.min(asks.count++, answers.length - 1)] ?? okWith([]),
    });
    return { gate, asks };
}
const gameIds = (sources: PinnedSource[]) => sources.map(s => s.gameId);

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-source-gate-'));
});
afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

describe('SourceGate.switchedOn', () => {
    it('SETTINGS-177: a pass over every game reads the files once, and never plugins.json', () => {
        const read = vi.spyOn(fs, 'readFileSync');
        const { gate, asks } = gateOver([okWith([])]);
        expect(gameIds(gate.switchedOn())).toEqual(GAMES);
        expect(asks.count).toBe(1);
        expect(read.mock.calls.filter(([f]) => f === file())).toHaveLength(0);
    });

    it('SETTINGS-177: live() and blocked() also take one read for their whole pass', () => {
        const { gate, asks } = gateOver([okWith(['g1'])]);
        expect(gameIds(gate.live())).toEqual(['g2', 'g3', 'g4']);
        expect(asks.count).toBe(1);
        gate.blocked();
        expect(asks.count).toBe(2);
    });

    it('SETTINGS-177: a file changed in the middle of a pass is not seen until the next pass', () => {
        const { gate } = gateOver([okWith(['g1']), { kind: 'problem', reason: 'damaged' }]);
        expect(gameIds(gate.switchedOn())).toEqual(['g2', 'g3', 'g4']);
        /* the next pass sees the damaged file: every source with a plugin is listed, and blocked */
        expect(gameIds(gate.switchedOn())).toEqual(GAMES);
    });
});
