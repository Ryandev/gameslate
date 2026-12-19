import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    GameManifestSchema,
    type GamePack,
    type GameState,
    type ServerWsMessage,
} from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_MISSION_LABELS } from './mission-labels.js';
import { PackCatalog } from './pack-views.js';
import { GameSlateDaemon } from './server.js';

/*
 * A title-phase state is never the player's progress (#86): gameslate-idtech1's attract demos
 * report Doom's demo as `title` at the demo's map, with the demo marine's position, and the core
 * logged "entered" for the map and kept the demo's level as the last session played.
 */

const played: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'e1m3',
    position: { x: 0, y: 0, z: 0, headingDeg: 0 },
    inventory: ['pistol'],
    objectives: {},
    flags: {},
    counters: { health: 100 },
};
/* the attract demo: a level, a moving marine and what the demo marine holds, on the title */
const demo: GameState = {
    ...played,
    phase: 'title',
    locationId: 'e1m1',
    position: { x: 5, y: 0, z: 7, headingDeg: 90 },
    inventory: ['pistol', 'shotgun'],
    counters: { health: 42 },
};

/* in both games, 'armed' is decided by holding the shotgun */
const armedManifests = new Map(
    ['g', 'k'].map(gameId => [
        gameId,
        GameManifestSchema.parse({
            schemaVersion: 1,
            gameId,
            requiresStateSchema: 2,
            title: gameId,
            capabilities: [],
            locations: {
                e1m3: {
                    name: 'E1M3',
                    objectives: [{ id: 'armed', label: 'Armed', completedByItems: ['shotgun'] }],
                },
            },
            items: {},
        }),
    ]),
);

/* game h has no loaded plugin; g and k declare two plain variants */
const packOf = (id: string): GamePack => ({
    id,
    title: 'Game',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
        variants: [
            { id: 'rando', label: 'Rando' },
            { id: 'other', label: 'Other' },
        ],
    },
});

let tmp = '';
function daemonWithFrames(): { daemon: GameSlateDaemon; frames: ServerWsMessage[] } {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-title-phase-'));
    const daemon = new GameSlateDaemon({
        port: 0,
        webDistDir: tmp,
        configDir: tmp,
        ipcSocketPath: path.join(tmp, 's.sock'),
        network: { saved: false, fixed: false },
    });
    daemon.setPacks(
        new PackCatalog(
            [packOf('g'), packOf('k')],
            [],
            NO_MISSION_LABELS,
            new Map([
                ['g', { id: 'p', version: '1' }],
                ['k', { id: 'p', version: '1' }],
            ]),
        ),
    );
    const frames: ServerWsMessage[] = [];
    vi.spyOn(
        daemon as unknown as { broadcast: (m: ServerWsMessage) => void },
        'broadcast',
    ).mockImplementation(m => {
        frames.push(m);
    });
    return { daemon, frames };
}

/* a sample is taken twice: discrete changes wait for two samples that agree */
const ingestTwice = (daemon: GameSlateDaemon, state: GameState) => {
    daemon.ingestGameState('g', 2, ['location'], state);
    daemon.ingestGameState('g', 2, ['location'], state);
};
const ingestTwiceAs = (daemon: GameSlateDaemon, gameId: string, state: GameState) => {
    daemon.ingestGameState(gameId, 2, ['location'], state);
    daemon.ingestGameState(gameId, 2, ['location'], state);
};
const events = (frames: ServerWsMessage[]) =>
    frames.flatMap(f => (f.type === 'event' ? [`${f.event.kind} ${f.event.key}`] : []));
const savedState = (): unknown =>
    (JSON.parse(fs.readFileSync(path.join(tmp, 'last-session.json'), 'utf8')) as { state: unknown })
        .state;

afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmp, { recursive: true, force: true });
});

describe('SHELL-29: nothing on the title screen is told as the player’s', () => {
    it('entering a place on the title sends no "entered" event, and screens still get the state', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        ingestTwice(daemon, demo);
        expect(events(frames)).toEqual(['stage_entered e1m3']);
        expect(frames).toContainEqual(expect.objectContaining({ type: 'state:full', state: demo }));
    });

    it('a game that starts on the title sends no "entered" event for it', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, demo);
        expect(events(frames)).toEqual([]);
    });

    it("the demo's moves still reach screens", () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, demo);
        const position = { x: 6, y: 0, z: 8, headingDeg: 90 };
        daemon.ingestGameState('g', 2, ['location'], { ...demo, position });
        expect(frames).toContainEqual(
            expect.objectContaining({ type: 'state:patch', patch: { position } }),
        );
    });

    it('starting to play on the level the title showed enters it', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, demo);
        ingestTwice(daemon, { ...demo, phase: 'in_stage' });
        expect(events(frames)).toEqual(['stage_entered e1m1']);
    });

    it('a one-sample flicker of the title in play enters nothing again', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        daemon.ingestGameState('g', 2, ['location'], { ...played, phase: 'title' });
        ingestTwice(daemon, played);
        expect(events(frames)).toEqual(['stage_entered e1m3']);
        expect(frames.filter(f => f.type === 'state:full')).toHaveLength(1);
    });

    it('a game whose first sample is its title enters the place play starts at, and baselines what the game reports', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.ingestGameState('g', 2, ['location'], demo);
        ingestTwice(daemon, { ...demo, phase: 'in_stage', objectives: { exit: 'complete' } });
        expect(events(frames)).toEqual(['stage_entered e1m1']);
    });

    it('a game run again, starting on one title sample, enters its place again', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        daemon.ingestGameStopped('g');
        daemon.ingestGameState('g', 2, ['location'], { ...played, phase: 'title' });
        ingestTwice(daemon, played);
        expect(events(frames)).toEqual(['stage_entered e1m3', 'stage_entered e1m3']);
    });

    it('a one-sample title at another place, then play there, enters that place', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        daemon.ingestGameState('g', 2, ['location'], demo);
        ingestTwice(daemon, { ...demo, phase: 'in_stage' });
        expect(events(frames)).toEqual(['stage_entered e1m3', 'stage_entered e1m1']);
    });

    it('a torn read just after a one-sample title flicker is still held', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        daemon.ingestGameState('g', 2, ['location'], { ...played, phase: 'title' });
        daemon.ingestGameState('g', 2, ['location'], { ...played, inventory: ['pistol', 'bfg'] });
        ingestTwice(daemon, played);
        expect(events(frames)).toEqual(['stage_entered e1m3']);
    });

    it('a title sample at the place played gains no item, and play after it announces against before', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        ingestTwice(daemon, { ...demo, locationId: played.locationId });
        expect(events(frames)).toEqual(['stage_entered e1m3']);
        ingestTwice(daemon, played);
        ingestTwice(daemon, { ...played, inventory: ['pistol', 'shotgun'] });
        expect(events(frames)).toEqual([
            'stage_entered e1m3',
            'stage_entered e1m3',
            'item_gained shotgun',
        ]);
    });

    it("a title entered at another place takes no baseline from the demo's items", () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), armedManifests);
        ingestTwice(daemon, played);
        ingestTwice(daemon, demo);
        ingestTwice(daemon, played);
        ingestTwice(daemon, { ...played, inventory: ['pistol', 'shotgun'] });
        expect(events(frames)).toEqual([
            'stage_entered e1m3',
            'stage_entered e1m3',
            'item_gained shotgun',
            'objective_completed armed',
        ]);
    });

    /* an entry held for its variant in one game is not replayed into the next one, started on
     * its title: the first game's finished objectives would hide the second's */
    it("a game started on its title takes nothing from the last game's held entry", () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), armedManifests);
        const armed = { ...played, inventory: ['pistol', 'shotgun'] };
        ingestTwiceAs(daemon, 'g', armed);
        daemon.ingestGameState('g', 2, ['location'], {
            ...armed,
            locationId: 'e1m4',
            variant: 'rando',
        });
        ingestTwiceAs(daemon, 'k', demo);
        const other = { ...played, variant: 'other' };
        ingestTwiceAs(daemon, 'k', other);
        ingestTwiceAs(daemon, 'k', { ...other, inventory: ['pistol', 'shotgun'] });
        expect(events(frames).filter(e => !e.startsWith('stage_entered'))).toEqual([
            'item_gained shotgun',
            'objective_completed armed',
        ]);
    });
});

describe('SHELL-28: the last session kept is the last one played, never the title', () => {
    it('a session forgotten stays forgotten when the title comes next', () => {
        vi.spyOn(performance, 'now').mockReturnValue(1000);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { daemon } = daemonWithFrames();
        ingestTwice(daemon, played);
        ingestTwice(daemon, { ...played, counters: { health: 60 } });
        /* game h has no loaded plugin: g is no longer the last game played */
        ingestTwiceAs(daemon, 'h', played);
        ingestTwiceAs(daemon, 'g', demo);
        expect(fs.existsSync(path.join(tmp, 'last-session.json'))).toBe(false);
    });

    it('a title state after play leaves the played state saved, through the game stopping', () => {
        const { daemon } = daemonWithFrames();
        ingestTwice(daemon, played);
        ingestTwice(daemon, demo);
        daemon.ingestGameState('g', 2, ['location'], { ...demo, position: null });
        daemon.ingestGameStopped('g');
        expect(savedState()).toEqual(played);
    });

    it('a game that only showed its title keeps the session played before', () => {
        const { daemon } = daemonWithFrames();
        ingestTwice(daemon, played);
        daemon.ingestGameStopped('g');
        ingestTwice(daemon, demo);
        daemon.ingestGameStopped('g');
        expect(savedState()).toEqual(played);
    });

    it('leaving play for the title writes the state played last, which the interval held back', () => {
        /* a clock that doesn't move: every write after the first is inside the 3 s interval */
        vi.spyOn(performance, 'now').mockReturnValue(1000);
        const { daemon } = daemonWithFrames();
        ingestTwice(daemon, played);
        const hurt = { ...played, counters: { health: 60 } };
        ingestTwice(daemon, hurt);
        expect(savedState()).toEqual(played);
        ingestTwice(daemon, demo);
        expect(savedState()).toEqual(hurt);
    });
});
