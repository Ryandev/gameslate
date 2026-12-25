import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GamePack, GameState, ServerWsMessage } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_MISSION_LABELS, type ExtractedLabels } from './mission-labels.js';
import { PackCatalog } from './pack-views.js';
import { GameSlateDaemon } from '../server.js';

const state = (hearts: number): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'field',
    position: { x: 0, y: 0, z: 0, headingDeg: 0, roomId: 0 },
    inventory: [],
    objectives: {},
    flags: {},
    counters: { hearts, steps: 0 },
});

const pack: GamePack = {
    id: 'g',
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
    },
    describeState: s => [`${s.counters?.hearts ?? 0} hearts`],
    ui: { statusStrip: s => ({ label: `Hearts ${s.counters?.hearts ?? 0}` }) },
};

let tmp = '';
function daemonWithFrames(packs: PackCatalog, port = 0) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-views-'));
    const daemon = new GameSlateDaemon({
        port,
        webDistDir: tmp,
        localAssetsDir: tmp,
        configDir: tmp,
        ipcSocketPath: null,
        network: { saved: false, fixed: false },
    });
    daemon.setPacks(packs);
    const frames: ServerWsMessage[] = [];
    vi.spyOn(
        daemon as unknown as { broadcast: (m: ServerWsMessage) => void },
        'broadcast',
    ).mockImplementation(m => {
        frames.push(m);
    });
    return { daemon, frames };
}
const views = (frames: ServerWsMessage[]) =>
    frames.flatMap(f => (f.type === 'pack:views' ? [f.views] : []));

describe('pack views', () => {
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it("runs the pack's code over the state and sends its views only when they change", () => {
        vi.useFakeTimers({ now: 1_000_000 });
        try {
            const { daemon, frames } = daemonWithFrames(
                new PackCatalog([pack], [], NO_MISSION_LABELS, new Map()),
            );
            daemon.ingestGameState('g', 2, ['location'], state(3));
            daemon.ingestGameState('g', 2, ['location'], {
                ...state(3),
                counters: { hearts: 3, steps: 1 },
            });
            daemon.ingestGameState('g', 2, ['location'], state(4));
            /* live changes (counters) land when the throttle window ends */
            vi.advanceTimersByTime(1000);
            expect(views(frames)).toEqual([
                { facts: ['3 hearts'], statusStrip: { label: 'Hearts 3' }, timelines: [] },
                { facts: ['4 hearts'], statusStrip: { label: 'Hearts 4' }, timelines: [] },
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    it('runs the code at once for a discrete change, and at most twice a second for live ones', () => {
        vi.useFakeTimers({ now: 1_000_000 });
        try {
            let calls = 0;
            const counted: GamePack = {
                ...pack,
                describeState: s => {
                    calls++;
                    return [`${s.counters?.hearts ?? 0} hearts, ${s.inventory?.length ?? 0} items`];
                },
            };
            const { daemon, frames } = daemonWithFrames(
                new PackCatalog([counted], [], NO_MISSION_LABELS, new Map()),
            );
            const at = (x: number, inventory: string[] = []): GameState => ({
                ...state(3),
                inventory,
                position: { x, y: 0, z: 0, headingDeg: 0, roomId: 0 },
            });
            daemon.ingestGameState('g', 2, ['location'], at(0));
            const afterEntry = calls;
            for (let x = 1; x <= 10; x++) {
                vi.advanceTimersByTime(20);
                daemon.ingestGameState('g', 2, ['location'], at(x));
            }
            expect(calls).toBe(afterEntry);
            vi.advanceTimersByTime(500);
            expect(calls).toBe(afterEntry + 1);
            /* an item (discrete, once two samples agree) recomputes at once */
            daemon.ingestGameState('g', 2, ['location'], at(10, ['key']));
            daemon.ingestGameState('g', 2, ['location'], at(10, ['key']));
            expect(views(frames).at(-1)?.facts).toEqual(['3 hearts, 1 items']);
        } finally {
            vi.useRealTimers();
        }
    });

    it("MISSIONS-32: hands the pack's code the names this PC's build gave its locations", () => {
        const named: GamePack = {
            ...pack,
            describeState: (s, context) => [context?.locationName(s.locationId ?? '') ?? 'no name'],
        };
        const asked: string[] = [];
        const catalog = new PackCatalog([named], [], NO_MISSION_LABELS, new Map()).useLocationNames(
            gameId => {
                asked.push(gameId);
                return { field: 'Hyrule Field' };
            },
        );
        expect(catalog.viewsMessage('g', state(3))?.views.facts).toEqual(['Hyrule Field']);
        expect(asked).toEqual(['g']);
        expect(
            new PackCatalog([named], [], NO_MISSION_LABELS, new Map()).viewsMessage('g', state(3))
                ?.views.facts,
        ).toEqual(['no name']);
    });

    it('sends nothing for a game without a pack', () => {
        const { daemon, frames } = daemonWithFrames(
            new PackCatalog([], [], NO_MISSION_LABELS, new Map()),
        );
        daemon.ingestGameState('g', 2, ['location'], state(3));
        expect(views(frames)).toEqual([]);
    });

    it("keeps the daemon up when a pack's code throws", () => {
        const broken: GamePack = {
            ...pack,
            describeState: () => {
                throw new Error('bug');
            },
        };
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { daemon, frames } = daemonWithFrames(
            new PackCatalog(
                [broken],
                [],
                NO_MISSION_LABELS,
                new Map([['g', { id: 'p', version: '1.0.0' }]]),
            ),
        );
        daemon.ingestGameState('g', 2, ['location'], state(3));
        daemon.ingestGameState('g', 2, ['location'], state(4));
        expect(views(frames)).toEqual([]);
        expect(frames.some(f => f.type === 'state:full')).toBe(true);
        expect(err).toHaveBeenCalledTimes(1);
        err.mockRestore();
    });
});

describe('PackCatalog data', () => {
    it("serves a pack's data without its code", () => {
        const data = new PackCatalog([pack], [], NO_MISSION_LABELS, new Map()).findData('g');
        expect(data && Object.keys(data).sort()).toEqual([
            'buildsAssets',
            'catalogue',
            'id',
            'title',
            'world',
        ]);
        expect(
            new PackCatalog([pack], [], NO_MISSION_LABELS, new Map()).findData('other'),
        ).toBeUndefined();
    });

    /* Review fix: a game whose maps are built on the PC said "No floorplan is registered" before
     * the player had built any; the app needs to know the game builds them */
    it("says whether a loaded plugin's asset code builds the game's assets", () => {
        expect(
            new PackCatalog([pack], ['g'], NO_MISSION_LABELS, new Map()).findData('g')
                ?.buildsAssets,
        ).toBe(true);
        expect(
            new PackCatalog([pack], ['other'], NO_MISSION_LABELS, new Map()).findData('g')
                ?.buildsAssets,
        ).toBe(false);
    });
});

/* labels as the reader returns them, each from one file */
const extracted = (labels: Record<string, string>): ExtractedLabels => ({
    labels,
    fileOf: new Map(Object.keys(labels).map(id => [id, 'labels/old.json'])),
});

describe('PackCatalog mission labels', () => {
    const starred: GamePack = {
        ...pack,
        catalogue: {
            ...pack.catalogue,
            missions: [
                { id: 's1', title: 'Star 1', group: 'main', done: { flag: 'a' } },
                { id: 's2', title: 'Star 2', group: 'main', done: { flag: 'b' } },
            ],
        },
        describeState: (_s, c) => [`act: ${c?.missionTitle('s1') ?? 'no context'}`],
    };
    const labelled = (labels: Record<string, string>) =>
        new PackCatalog([starred], [], () => extracted(labels), new Map());

    /* one place for every consumer: the Missions panel reads the served pack, the AI the views */
    it('serves the extracted titles, and gives them to the pack code that writes the AI facts', () => {
        const catalog = labelled({ s1: 'Lantern Peak Climb' });
        expect(catalog.findData('g')?.catalogue.missions.map(m => m.title)).toEqual([
            'Lantern Peak Climb',
            'Star 2',
        ]);
        expect(catalog.viewsMessage('g', state(3))?.views.facts).toEqual([
            'act: Lantern Peak Climb',
        ]);
    });

    it('serves the catalogue titles before any build', () => {
        const catalog = labelled({});
        expect(catalog.findData('g')?.catalogue.missions.map(m => m.title)).toEqual([
            'Star 1',
            'Star 2',
        ]);
        expect(catalog.viewsMessage('g', state(3))?.views.facts).toEqual(['act: Star 1']);
    });

    /* a plugin update that drops or renames a mission leaves the player's old labels behind:
     * the pack still serves, its labels unapplied, and the problem says which file and what to do */
    it('serves committed titles beside the problem when labels name missions the pack lacks', () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const catalog = labelled({ s1: 'Lantern Peak', s9: 'Gone' });
            const data = catalog.findData('g');
            expect(data?.catalogue.missions.map(m => m.title)).toEqual(['Star 1', 'Star 2']);
            expect(data?.missionLabelsProblem).toMatch(/labels\/old\.json labels s9.*rebuilt/);
            expect(catalog.viewsMessage('g', state(3))?.views.facts).toEqual(['act: Star 1']);
            /* its own line, naming the file, once, and not blamed on the plugin's code */
            expect(err).toHaveBeenCalledTimes(1);
            expect(String(err.mock.calls[0]?.[0])).toMatch(/^\[labels\] g: .*labels\/old\.json/);
        } finally {
            err.mockRestore();
        }
    });

    it("reports a labels file that can't be read, with the views still running", () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
            const broken = new PackCatalog(
                [starred],
                [],
                () => {
                    throw new Error('/x/labels/bad.json is not JSON');
                },
                new Map(),
            );
            expect(broken.findData('g')?.missionLabelsProblem).toMatch(
                /^\/x\/labels\/bad\.json is not JSON\. .*rebuilt/,
            );
            expect(broken.viewsMessage('g', state(3))?.views.facts).toEqual(['act: Star 1']);
            expect(err).toHaveBeenCalledTimes(1);
            expect(String(err.mock.calls[0]?.[0])).toMatch(/\[labels\] g: \/x\/labels\/bad\.json/);
        } finally {
            err.mockRestore();
        }
    });

    it('says nothing of labels when they are fine', () => {
        expect(labelled({ s1: 'x' }).findData('g')).not.toHaveProperty('missionLabelsProblem');
    });
});

describe('/api/packs', () => {
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it("serves a covered game's pack data, and 404 for any other", async () => {
        const { daemon } = daemonWithFrames(
            new PackCatalog([pack], [], NO_MISSION_LABELS, new Map()),
        );
        await daemon.start();
        const port = daemon.port;
        try {
            const ok = await fetch(`http://127.0.0.1:${port}/api/packs/g`);
            expect(ok.status).toBe(200);
            expect(await ok.json()).toMatchObject({ id: 'g', title: 'Game' });
            expect((await fetch(`http://127.0.0.1:${port}/api/packs/nope`)).status).toBe(404);
        } finally {
            await daemon.stop();
        }
    });

    /* phones cache hard: the pack is revalidated every time, so a rebuild's labels show */
    it('answers a pack the device already has with 304, and a relabelled one in full', async () => {
        let labels: Record<string, string> = {};
        const starred: GamePack = {
            ...pack,
            catalogue: {
                ...pack.catalogue,
                missions: [{ id: 's1', title: 'Star 1', group: 'main', done: { flag: 'a' } }],
            },
        };
        const { daemon } = daemonWithFrames(
            new PackCatalog([starred], [], () => extracted(labels), new Map()),
        );
        await daemon.start();
        const port = daemon.port;
        try {
            const url = `http://127.0.0.1:${port}/api/packs/g`;
            const first = await fetch(url);
            expect(first.headers.get('cache-control')).toBe('no-cache');
            const etag = first.headers.get('etag') ?? '';
            expect(etag).not.toBe('');
            const again = await fetch(url, { headers: { 'If-None-Match': etag } });
            expect(again.status).toBe(304);
            labels = { s1: 'Lantern Peak' };
            const rebuilt = await fetch(url, { headers: { 'If-None-Match': etag } });
            expect(rebuilt.status).toBe(200);
            expect(await rebuilt.json()).toMatchObject({
                catalogue: { missions: [{ title: 'Lantern Peak' }] },
            });
        } finally {
            await daemon.stop();
        }
    });
});

describe('PackCatalog named conditions (NAMEDCOND-02)', () => {
    const named = (
        done: { ref: string },
        conditions: GamePack['catalogue']['conditions'],
    ): GamePack => ({
        ...pack,
        catalogue: {
            ...pack.catalogue,
            conditions,
            missions: [{ id: 'm', title: 'M', group: 'main', done }],
        },
    });

    it('reads a pack resolved and serves it short', () => {
        const p = named({ ref: 'got' }, { got: { counter: 'hearts', gte: 2 } });
        const catalogue = new PackCatalog([p], [], NO_MISSION_LABELS, new Map());
        expect(catalogue.findCatalogue('g')?.missions[0]?.done).toEqual({
            counter: 'hearts',
            gte: 2,
        });
        expect(catalogue.findData('g')?.catalogue.missions[0]?.done).toEqual({ ref: 'got' });
    });

    it('leaves out a pack with a name that names nothing, and says so', () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const catalogue = new PackCatalog(
            [named({ ref: 'ghost' }, {})],
            [],
            NO_MISSION_LABELS,
            new Map(),
        );
        expect(catalogue.provides('g')).toBe(false);
        expect(err).toHaveBeenCalledWith(expect.stringContaining('unknown condition "ghost"'));
        err.mockRestore();
    });
});
