import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GameState, ServerWsMessage } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameSlateDaemon } from './server.js';

const base: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'clock_town',
    position: { x: 0, y: 0, z: 0, headingDeg: 0, roomId: 0 },
    inventory: ['sword'],
    objectives: {},
    flags: {},
    counters: { hearts: 3, clock_minutes: 360 },
    flagSets: { owls: [0, 0] },
};

let tmp = '';
function daemonWithFrames(): { daemon: GameSlateDaemon; frames: ServerWsMessage[] } {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-ingest-'));
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        localAssetsDir: tmp,
        configDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
    });
    const frames: ServerWsMessage[] = [];
    vi.spyOn(
        daemon as unknown as { broadcast: (m: ServerWsMessage) => void },
        'broadcast',
    ).mockImplementation(m => {
        frames.push(m);
    });
    return { daemon, frames };
}
const patches = (frames: ServerWsMessage[]) =>
    frames.flatMap(f => (f.type === 'state:patch' ? [f.patch] : []));

describe('ingestGameState patches', () => {
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it.each<[keyof GameState, Partial<GameState>]>([
        ['counters', { counters: { hearts: 4, clock_minutes: 360 } }],
        ['variant', { variant: 'master_quest' }],
    ])('a change to %s alone reaches connected screens', (field, change) => {
        const { daemon, frames } = daemonWithFrames();
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], { ...base, ...change });
        expect(patches(frames)).toEqual([{ [field]: change[field] }]);
    });

    it('a flagSets change is sent once two samples agree (a torn read is never shown)', () => {
        const { daemon, frames } = daemonWithFrames();
        const next = { ...base, flagSets: { owls: [1, 0] } };
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], next);
        expect(patches(frames)).toEqual([]);
        daemon.ingestGameState('g', 2, ['location'], next);
        expect(patches(frames)).toEqual([{ flagSets: { owls: [1, 0] } }]);
    });

    it('a one-sample flagSets glitch is never sent', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], { ...base, flagSets: { owls: [255, 255] } });
        daemon.ingestGameState('g', 2, ['location'], base);
        expect(patches(frames)).toEqual([]);
    });

    it('a counter change alongside an inventory change is in the same patch', () => {
        const { daemon, frames } = daemonWithFrames();
        const next = {
            ...base,
            inventory: ['sword', 'bow'],
            counters: { hearts: 4, clock_minutes: 360 },
        };
        daemon.ingestGameState('g', 2, ['location'], base);
        /* inventory needs two identical samples (torn-read debounce); counters don't */
        daemon.ingestGameState('g', 2, ['location'], next);
        daemon.ingestGameState('g', 2, ['location'], next);
        const merged = Object.assign({}, ...patches(frames)) as Partial<GameState>;
        expect(merged.counters).toEqual(next.counters);
        expect(merged.inventory).toEqual(next.inventory);
    });

    it('an unchanged sample sends nothing', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.ingestGameState('g', 2, ['location'], base);
        /* provenance.asOf changes every sample: it must not cause a frame */
        daemon.ingestGameState('g', 2, ['location'], {
            ...base,
            provenance: { source: 'ram', asOf: 99 },
            counters: { ...base.counters },
        });
        expect(patches(frames)).toEqual([]);
    });
});

describe('ingestGameState item events with an unread inventory', () => {
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const { inventory: _read, ...unread } = base;
    const gained = (frames: ServerWsMessage[]) =>
        frames.flatMap(f =>
            f.type === 'event' && f.event.kind === 'item_gained' ? [f.event.key] : [],
        );
    /* a sample is taken twice: discrete changes wait for two samples that agree */
    const ingestTwice = (daemon: GameSlateDaemon, state: GameState) => {
        daemon.ingestGameState('g', 2, ['location'], state);
        daemon.ingestGameState('g', 2, ['location'], state);
    };

    it('announces only what is new since before a location change it was unread across', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, base);
        ingestTwice(daemon, { ...unread, locationId: 'loading' });
        ingestTwice(daemon, { ...base, locationId: 'loading', inventory: ['sword', 'bow'] });
        expect(gained(frames)).toEqual(['bow']);
    });

    it('takes the first read of a game that started unread as its baseline', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, unread);
        ingestTwice(daemon, { ...base, inventory: ['sword', 'shield'] });
        expect(gained(frames)).toEqual([]);
        ingestTwice(daemon, { ...base, inventory: ['sword', 'shield', 'bow'] });
        expect(gained(frames)).toEqual(['bow']);
    });
});
