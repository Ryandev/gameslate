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
import type { LiveSession } from './live-session.js';
import { NO_MISSION_LABELS } from './pack/mission-labels.js';
import { PackCatalog } from './pack/pack-views.js';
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
        ipcSocketPath: null,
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

/*
 * A run's states are the player's only once it reaches play (#111): on the gaming PC, SotN's
 * boot (`loading` in `menus`, before any save was loaded) was kept as the last session, over the
 * player's own.
 */
const boot: GameState = {
    phase: 'loading',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'menus',
    position: null,
    objectives: {},
    flags: {},
};
const titleMenus: GameState = { ...boot, phase: 'title' };
const fileSelect: GameState = { ...boot, phase: 'menu' };
/* an intro movie before the title, at a real place, with no save loaded */
const introMovie: GameState = { ...played, phase: 'cutscene', locationId: 'e1m2' };
const savedSessionIn = (dir: string) => {
    const file = path.join(dir, 'last-session.json');
    return fs.existsSync(file)
        ? (JSON.parse(fs.readFileSync(file, 'utf8')) as { state: unknown }).state
        : null;
};

describe('SHELL-28, SHELL-29: a run is kept and told only once it reaches play', () => {
    it('boot, then the title, then play: only play is kept, and only its place is entered', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, boot);
        expect(savedSessionIn(tmp)).toBeNull();
        ingestTwice(daemon, titleMenus);
        ingestTwice(daemon, fileSelect);
        ingestTwice(daemon, { ...boot, locationId: 'e1m3' });
        expect(savedSessionIn(tmp)).toBeNull();
        ingestTwice(daemon, played);
        expect(savedState()).toEqual(played);
        expect(events(frames)).toEqual(['stage_entered e1m3']);
        /* screens are told which full states are the player's */
        const told = frames.flatMap(f => (f.type === 'state:full' ? [f.played] : []));
        expect(told.at(0)).toBe(false);
        expect(told.at(-1)).toBe(true);
    });

    it('a screen that joins is told whether the state is the player’s (the welcome sends the live record)', () => {
        const { daemon } = daemonWithFrames();
        const live = () => (daemon as unknown as { live: LiveSession }).live;
        ingestTwice(daemon, boot);
        expect(live().played).toBe(false);
        ingestTwice(daemon, played);
        expect(live().played).toBe(true);
        ingestTwice(daemon, { ...played, phase: 'paused' });
        expect(live().played).toBe(true);
        ingestTwice(daemon, titleMenus);
        expect(live().played).toBe(false);
    });

    it('boot keeps the session played before, through the game stopping', () => {
        const { daemon } = daemonWithFrames();
        ingestTwice(daemon, played);
        daemon.ingestGameStopped('g');
        ingestTwice(daemon, boot);
        expect(savedState()).toEqual(played);
        ingestTwice(daemon, titleMenus);
        daemon.ingestGameStopped('g');
        expect(savedState()).toEqual(played);
    });

    it('a game with no loaded plugin, seen only before play, neither replaces nor forgets the session played', () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { daemon } = daemonWithFrames();
        ingestTwice(daemon, played);
        ingestTwiceAs(daemon, 'h', boot);
        ingestTwiceAs(daemon, 'h', titleMenus);
        daemon.ingestGameStopped('h');
        expect(savedState()).toEqual(played);
        expect(err).not.toHaveBeenCalled();
    });

    it('play, then a loading screen into the next stage, then play: the loading screen is the session, and the next stage is entered', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        const loading: GameState = { ...played, phase: 'loading', locationId: 'e1m4' };
        ingestTwice(daemon, loading);
        expect(savedState()).toEqual(loading);
        const next: GameState = { ...played, locationId: 'e1m4' };
        ingestTwice(daemon, next);
        expect(savedState()).toEqual(next);
        expect(events(frames)).toEqual(['stage_entered e1m3', 'stage_entered e1m4']);
    });

    it('a loading screen in play gains items for the player, as play does', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        ingestTwice(daemon, { ...played, phase: 'loading', inventory: ['pistol', 'shotgun'] });
        expect(events(frames)).toEqual(['stage_entered e1m3', 'item_gained shotgun']);
    });

    it('play, then the pause menu: the paused state is the session, and the game stopping keeps it', () => {
        const { daemon } = daemonWithFrames();
        ingestTwice(daemon, played);
        const paused: GameState = { ...played, phase: 'paused', counters: { health: 80 } };
        ingestTwice(daemon, paused);
        daemon.ingestGameStopped('g');
        expect(savedState()).toEqual(paused);
    });

    it('play, then a menu in play (a shop, a map screen): it is the session', () => {
        const { daemon } = daemonWithFrames();
        ingestTwice(daemon, played);
        const menu: GameState = { ...played, phase: 'menu', counters: { health: 70 } };
        ingestTwice(daemon, menu);
        expect(savedState()).toEqual(menu);
    });

    it('play, then quit to the title: the state played last stays kept, and the file select and load after the title are before play again', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        ingestTwice(daemon, titleMenus);
        ingestTwice(daemon, fileSelect);
        ingestTwice(daemon, { ...boot, locationId: 'e1m2' });
        daemon.ingestGameStopped('g');
        expect(savedState()).toEqual(played);
        expect(events(frames)).toEqual(['stage_entered e1m3']);
    });

    it('a run that never reaches play keeps nothing and enters nothing', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, boot);
        ingestTwice(daemon, introMovie);
        ingestTwice(daemon, titleMenus);
        ingestTwice(daemon, { ...fileSelect, inventory: ['pistol', 'shotgun'] });
        daemon.ingestGameStopped('g');
        expect(savedSessionIn(tmp)).toBeNull();
        expect(events(frames)).toEqual([]);
    });

    it("an intro cutscene before play is not play: it isn't kept or entered, and the first stage after it is", () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, played);
        daemon.ingestGameStopped('g');
        ingestTwice(daemon, introMovie);
        expect(savedState()).toEqual(played);
        /* a new game's opening scene at its first place, then the stage itself */
        const opening: GameState = { ...introMovie, locationId: 'e1m1' };
        ingestTwice(daemon, opening);
        expect(savedState()).toEqual(played);
        const first: GameState = { ...opening, phase: 'in_stage' };
        ingestTwice(daemon, first);
        expect(savedState()).toEqual(first);
        expect(events(frames)).toEqual(['stage_entered e1m3', 'stage_entered e1m1']);
    });

    it('a cutscene after play is the session', () => {
        const { daemon } = daemonWithFrames();
        ingestTwice(daemon, played);
        const scene: GameState = { ...played, phase: 'cutscene', counters: { health: 90 } };
        ingestTwice(daemon, scene);
        expect(savedState()).toEqual(scene);
    });

    it('a run attached during its pause menu counts play from its first stage', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, { ...played, phase: 'paused' });
        expect(savedSessionIn(tmp)).toBeNull();
        ingestTwice(daemon, played);
        expect(savedState()).toEqual(played);
        expect(events(frames)).toEqual(['stage_entered e1m3']);
    });

    it('items read before play are no gain: play baselines them', () => {
        const { daemon, frames } = daemonWithFrames();
        ingestTwice(daemon, { ...fileSelect, locationId: 'e1m3', inventory: ['pistol'] });
        ingestTwice(daemon, { ...played, inventory: ['pistol', 'shotgun'] });
        ingestTwice(daemon, { ...played, inventory: ['pistol', 'shotgun', 'bfg'] });
        expect(events(frames)).toEqual(['stage_entered e1m3', 'item_gained bfg']);
    });
});
