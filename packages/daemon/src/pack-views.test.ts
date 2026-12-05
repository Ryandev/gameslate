import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { GamePack, GameState, ServerWsMessage } from '@gameslate/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PackCatalog } from './pack-views.js';
import { GameSlateDaemon } from './server.js';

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
        ipcSocketPath: path.join(tmp, 's.sock'),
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
            const { daemon, frames } = daemonWithFrames(new PackCatalog([pack], []));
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
                    return [`${s.counters?.hearts ?? 0} hearts, ${s.inventory.length} items`];
                },
            };
            const { daemon, frames } = daemonWithFrames(new PackCatalog([counted], []));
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

    it('sends nothing for a game without a pack', () => {
        const { daemon, frames } = daemonWithFrames(new PackCatalog([], []));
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
        const { daemon, frames } = daemonWithFrames(new PackCatalog([broken], []));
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
        const data = new PackCatalog([pack], []).findData('g');
        expect(data && Object.keys(data).sort()).toEqual([
            'buildsAssets',
            'catalogue',
            'id',
            'title',
            'world',
        ]);
        expect(new PackCatalog([pack], []).findData('other')).toBeUndefined();
    });

    /* Review fix: a game whose maps are built on the PC said "No floorplan is registered" before
     * the player had built any; the app needs to know the game builds them */
    it("says whether a loaded plugin's asset code builds the game's assets", () => {
        expect(new PackCatalog([pack], ['g']).findData('g')?.buildsAssets).toBe(true);
        expect(new PackCatalog([pack], ['other']).findData('g')?.buildsAssets).toBe(false);
    });
});

describe('/api/packs', () => {
    afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

    it("serves a covered game's pack data, and 404 for any other", async () => {
        const port = 16300 + Math.floor(Math.random() * 400);
        const { daemon } = daemonWithFrames(new PackCatalog([pack], []), port);
        await daemon.start();
        try {
            const ok = await fetch(`http://127.0.0.1:${port}/api/packs/g`);
            expect(ok.status).toBe(200);
            expect(await ok.json()).toMatchObject({ id: 'g', title: 'Game' });
            expect((await fetch(`http://127.0.0.1:${port}/api/packs/nope`)).status).toBe(404);
        } finally {
            await daemon.stop();
        }
    });
});
