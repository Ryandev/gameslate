import fs from 'node:fs';
import { wireAllowed } from './testing/consent.js';
import os from 'node:os';
import path from 'node:path';
import { GameManifestSchema, type GameState, type ServerWsMessage } from '@gameslate/sdk';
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
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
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

describe('a blocked game (SETTINGS-74, 78)', () => {
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const blockFile = () => path.join(tmp, 'reading-blocks.json');
    const writeBlocks = (text: string) => fs.writeFileSync(blockFile(), text);
    const reading = {
        type: 'bridge:reading',
        gameId: 'g',
        program: 'x',
        pid: 1,
        buildId: null,
    };
    const fromWrapper = (daemon: GameSlateDaemon) =>
        (daemon as unknown as { handleIpcMessage: (m: object) => void }).handleIpcMessage(reading);

    /* the daemon asks the file itself, with no plugin control wired in yet (the window while it
     * starts), whatever sends the state */
    it("drops the game's state and its reading record, and takes them again once allowed", () => {
        const { daemon, frames } = daemonWithFrames();
        writeBlocks('{"games":["g"],"folders":[]}');
        daemon.ingestGameState('g', 2, ['location'], base);
        fromWrapper(daemon);
        expect(daemon.activeGame()).toBeNull();
        expect(frames).toEqual([]);
        expect(daemon.readingNow.list()).toEqual([]);
        writeBlocks('{"games":[],"folders":[]}');
        daemon.ingestGameState('g', 2, ['location'], base);
        expect(daemon.activeGame()).toBe('g');
    });

    it('drops every game while the block file is damaged', () => {
        const { daemon } = daemonWithFrames();
        writeBlocks('{broken');
        daemon.ingestGameState('g', 2, ['location'], base);
        fromWrapper(daemon);
        expect(daemon.activeGame()).toBeNull();
        expect(daemon.readingNow.list()).toEqual([]);
    });

    it('takes a game while no block file exists', () => {
        const { daemon } = daemonWithFrames();
        daemon.ingestGameState('g', 2, ['location'], base);
        expect(daemon.activeGame()).toBe('g');
    });
});

describe("a launch wrapper's reading record (SETTINGS-71)", () => {
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const message = {
        type: 'bridge:reading',
        gameId: 'g',
        program: 'soh\u202E.elf',
        pid: 4123,
        buildId: 'abc',
    } as const;
    const handle = (d: GameSlateDaemon, m: object) =>
        (d as unknown as { handleIpcMessage: (m: object) => void }).handleIpcMessage(m);

    it('is kept, with the name cleaned, until the game stops', () => {
        const { daemon } = daemonWithFrames();
        wireAllowed(daemon, tmp);
        handle(daemon, message);
        expect(daemon.readingNow.list()).toMatchObject([
            { gameId: 'g', program: 'soh.elf', pid: 4123, buildId: 'abc', how: 'launch wrapper' },
        ]);
        daemon.ingestGameStopped('g');
        expect(daemon.readingNow.list()).toEqual([]);
    });
});

describe('ingestGameState patches', () => {
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it('a change to counters alone reaches connected screens', () => {
        const { daemon, frames } = daemonWithFrames();
        const counters = { hearts: 4, clock_minutes: 360 };
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], { ...base, counters });
        expect(patches(frames)).toEqual([{ counters }]);
    });

    /* the variant says whether items decide objectives, so it is held as discrete progress is */
    it('a change to the variant alone is sent once two samples agree', () => {
        const { daemon, frames } = daemonWithFrames();
        const next = { ...base, variant: 'master_quest' };
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], next);
        expect(patches(frames)).toEqual([]);
        daemon.ingestGameState('g', 2, ['location'], next);
        expect(patches(frames)).toEqual([{ variant: 'master_quest' }]);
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

/* Objectives a manifest's items decide read only in a plain run, so a variant must not flicker. */
describe('ingestGameState objective events', () => {
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    const manifest = GameManifestSchema.parse({
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 2,
        title: 'G',
        capabilities: [],
        locations: {
            clock_town: {
                name: 'Clock Town',
                objectives: [
                    { id: 'emerald', label: 'Emerald', completedByItems: ['kokiri_emerald'] },
                ],
            },
        },
        items: {},
    });
    const events = (frames: ServerWsMessage[]) =>
        frames.flatMap(f =>
            f.type === 'event' && f.event.kind !== 'stage_entered' ? [f.event.kind] : [],
        );

    /* Regression: one sample without its variant read as a plain run, so the emerald held in a
     * run of unknown shuffling completed the objective the game reports incomplete. */
    it('a sample that loses its variant once announces nothing', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), new Map([['g', manifest]]));
        const rando: GameState = {
            ...base,
            variant: 'rando',
            inventory: ['kokiri_emerald'],
            objectives: { emerald: 'incomplete' },
        };
        const { variant: _torn, ...torn } = rando;
        daemon.ingestGameState('g', 2, ['location'], rando);
        daemon.ingestGameState('g', 2, ['location'], rando);
        daemon.ingestGameState('g', 2, ['location'], torn);
        daemon.ingestGameState('g', 2, ['location'], rando);
        expect(events(frames)).toEqual([]);
    });

    /* Regression: entering a location took its baseline from the raw sample, so one torn there
     * (read as a plain run) recorded the emerald held as complete, and its real completion later
     * went unannounced. */
    it('a torn variant on entering a location fakes no baseline', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), new Map([['g', manifest]]));
        const rando: GameState = { ...base, variant: 'rando', inventory: ['kokiri_emerald'] };
        const { variant: _torn, ...torn } = { ...rando, locationId: 'termina' };
        const entered = { ...rando, locationId: 'termina' };
        const completed: GameState = { ...entered, objectives: { emerald: 'complete' } };
        daemon.ingestGameState('g', 2, ['location'], rando);
        daemon.ingestGameState('g', 2, ['location'], rando);
        daemon.ingestGameState('g', 2, ['location'], torn);
        daemon.ingestGameState('g', 2, ['location'], entered);
        daemon.ingestGameState('g', 2, ['location'], entered);
        expect(events(frames)).toEqual([]);
        daemon.ingestGameState('g', 2, ['location'], completed);
        daemon.ingestGameState('g', 2, ['location'], completed);
        daemon.ingestGameState('g', 2, ['location'], completed);
        expect(events(frames)).toEqual(['objective_completed']);
    });

    /* Regression: a rando save loaded at a new location kept the variant before it (none) for its
     * entry, and the baseline taken then, under a plain run's rules, recorded the emerald held as
     * complete; the variant confirmed a sample later didn't undo it. */
    it('a real variant change on entering a location rebuilds the baseline', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), new Map([['g', manifest]]));
        const loaded: GameState = {
            ...base,
            locationId: 'termina',
            variant: 'rando',
            inventory: ['kokiri_emerald'],
        };
        const completed: GameState = { ...loaded, objectives: { emerald: 'complete' } };
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], loaded);
        daemon.ingestGameState('g', 2, ['location'], loaded);
        expect(events(frames)).toEqual([]);
        daemon.ingestGameState('g', 2, ['location'], completed);
        daemon.ingestGameState('g', 2, ['location'], completed);
        daemon.ingestGameState('g', 2, ['location'], completed);
        expect(events(frames)).toEqual(['objective_completed']);
    });

    /* Regression: the rebuilt baseline was taken from the sample that confirmed the variant, so
     * an item gained between the entry and it was never announced. */
    it('an item gained before a variant change on entry is confirmed is announced once', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), new Map([['g', manifest]]));
        const loaded: GameState = {
            ...base,
            locationId: 'termina',
            variant: 'rando',
            inventory: ['kokiri_emerald'],
        };
        const gained: GameState = { ...loaded, inventory: ['kokiri_emerald', 'bow'] };
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], loaded);
        daemon.ingestGameState('g', 2, ['location'], gained);
        daemon.ingestGameState('g', 2, ['location'], gained);
        daemon.ingestGameState('g', 2, ['location'], gained);
        const announced = frames.flatMap(f =>
            f.type === 'event' && f.event.kind !== 'stage_entered' ? [f.event.key] : [],
        );
        expect(announced).toEqual(['bow']);
    });

    /* Regression: a second location entered before the first's variant was confirmed dropped the
     * progress from before the first, and kept the baseline its held variant had seeded. */
    it.each<[string, string[]]>([
        ['confirmed at once', ['kokiri_emerald']],
        ['held again', ['kokiri_emerald', 'bow']],
    ])('a second entry before the variant is confirmed (%s) rebuilds the baseline', (_n, inv) => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), new Map([['g', manifest]]));
        const loaded: GameState = {
            ...base,
            locationId: 'termina',
            variant: 'rando',
            inventory: ['kokiri_emerald'],
        };
        const moved: GameState = { ...loaded, locationId: 'woods', inventory: inv };
        const completed: GameState = { ...moved, objectives: { emerald: 'complete' } };
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], loaded);
        daemon.ingestGameState('g', 2, ['location'], moved);
        daemon.ingestGameState('g', 2, ['location'], moved);
        daemon.ingestGameState('g', 2, ['location'], completed);
        daemon.ingestGameState('g', 2, ['location'], completed);
        daemon.ingestGameState('g', 2, ['location'], completed);
        expect(events(frames).filter(kind => kind !== 'item_gained')).toEqual([
            'objective_completed',
        ]);
    });

    /* Regression: a second entry before the variant was confirmed rebuilt the baseline wholly from
     * before the first, so the items read at the first, unread at the second, were announced again
     * once read: only what the variant decides is put back. */
    it("a second entry before the variant is confirmed keeps the first entry's inventory", () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), new Map([['g', manifest]]));
        const loaded: GameState = {
            ...base,
            locationId: 'termina',
            variant: 'rando',
            inventory: ['sword', 'mask_a', 'mask_b'],
        };
        const { inventory: _unread, ...menu } = { ...loaded, locationId: 'menu' };
        const menuRead: GameState = { ...loaded, locationId: 'menu' };
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], loaded);
        for (let i = 0; i < 3; i++) daemon.ingestGameState('g', 2, ['location'], menu);
        for (let i = 0; i < 3; i++) daemon.ingestGameState('g', 2, ['location'], menuRead);
        expect(events(frames)).toEqual([]);
    });

    /* A status the game reported at the first entry isn't the variant's to undo: reported again
     * later, it isn't news. */
    it('a second entry before the variant is confirmed keeps statuses the game reported', () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), new Map([['g', manifest]]));
        const loaded: GameState = {
            ...base,
            locationId: 'termina',
            variant: 'rando',
            objectives: { boss: 'complete' },
        };
        const moved: GameState = { ...loaded, locationId: 'woods', objectives: {} };
        const reported: GameState = { ...moved, objectives: { boss: 'complete' } };
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], loaded);
        for (let i = 0; i < 3; i++) daemon.ingestGameState('g', 2, ['location'], moved);
        for (let i = 0; i < 3; i++) daemon.ingestGameState('g', 2, ['location'], reported);
        expect(events(frames)).toEqual([]);
    });

    it("gaining an objective's item announces it", () => {
        const { daemon, frames } = daemonWithFrames();
        daemon.setRegistry(new Map(), new Map([['g', manifest]]));
        const gained = { ...base, inventory: ['sword', 'kokiri_emerald'] };
        daemon.ingestGameState('g', 2, ['location'], base);
        daemon.ingestGameState('g', 2, ['location'], gained);
        daemon.ingestGameState('g', 2, ['location'], gained);
        expect(events(frames)).toEqual(['item_gained', 'objective_completed']);
    });
});
