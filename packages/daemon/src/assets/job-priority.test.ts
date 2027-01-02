import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { QuickJSWASMModule } from 'quickjs-emscripten-core';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadQuickJs } from '@mabelguide/sdk/host';
import { runAssetJob, type JobEvent } from './job.js';
import { bringForward, placeMessage, readPlaceMessage } from './job-priority.js';

let quickJs: QuickJSWASMModule;
beforeAll(async () => {
    quickJs = await loadQuickJs();
});

const part = (id: string, ...locations: string[]) => ({ id, label: id, locations });

describe('bringForward', () => {
    it('MAP-330: puts the waiting parts that name the place first, the rest behind them in order', () => {
        const queue = [part('a', 'A'), part('b', 'B'), part('c', 'C'), part('b2', 'B')];
        bringForward(queue, 'B');
        expect(queue.map(p => p.id)).toEqual(['b', 'b2', 'a', 'c']);
    });

    it('MAP-330: a place no waiting part names, or none, leaves the queue as it was', () => {
        const queue = [part('a', 'A'), part('b', 'B')];
        bringForward(queue, 'nowhere');
        bringForward(queue, null);
        expect(queue.map(p => p.id)).toEqual(['a', 'b']);
    });

    it('MAP-331: moving back and forth keeps every part once, and the unmoved parts in their order', () => {
        const queue = [
            part('a1', 'A'),
            part('b1', 'B'),
            part('c1', 'C'),
            part('a2', 'A'),
            part('d1', 'D'),
        ];
        const before = queue.map(p => p.id).sort();
        for (const place of ['A', 'B', 'A', 'B', 'A', 'B']) bringForward(queue, place);
        expect(queue.map(p => p.id).sort()).toEqual(before);
        expect(queue.map(p => p.id)).toEqual(['b1', 'a1', 'a2', 'c1', 'd1']);
    });
});

describe('the place as a message to a running build', () => {
    it('MAP-332: a place message reads back, and anything else is not one', () => {
        expect(readPlaceMessage(placeMessage('m3'))).toEqual({ place: 'm3' });
        expect(readPlaceMessage(placeMessage(null))).toEqual({ place: null });
        expect(readPlaceMessage({ type: 'event' })).toBeNull();
        expect(readPlaceMessage('place')).toBeNull();
        expect(readPlaceMessage({ type: 'place', place: 3 })).toBeNull();
    });
});

/* three parts, each naming the place it builds */
const PLACES = `
globalThis.__gsAssets = {
    games: () => ['g'],
    listAssets: () => JSON.stringify({
        assets: ['m1', 'm2', 'm3', 'm4'].map(id => ({ id, label: id, locations: [id] })),
        notes: [],
    }),
    buildAsset: (gameId, id) => JSON.stringify([
        { kind: 'nav', id, graph: { schemaVersion: 1, areas: [], links: [] } },
    ]),
};`;

async function runWithMoves(opts: {
    dir: string;
    code: string;
    firstLocation?: string;
    /* told the started part's id and a way to enter a place, as the run goes */
    onStarted?: (id: string, enter: (place: string | null) => void) => void;
}): Promise<string[]> {
    const input = path.join(opts.dir, 'input.bin');
    fs.writeFileSync(input, Uint8Array.from([1]));
    const started: string[] = [];
    let enter: (place: string | null) => void = () => {};
    await runAssetJob(
        quickJs,
        {
            coreVersion: 'test',
            pluginId: 'p',
            assetCode: { pluginId: 'p', name: 'P', version: '1.0.0', sha256: 'c'.repeat(64) },
            gameId: 'g',
            code: opts.code,
            pinCategories: [],
            inputs: [input],
            pick: 'files',
            outDir: path.join(opts.dir, 'out'),
            ...(opts.firstLocation ? { firstLocation: opts.firstLocation } : {}),
        },
        {
            watchPlace: move => {
                enter = move;
            },
            onEvent: (e: JobEvent) => {
                if (e.kind !== 'started') return;
                started.push(e.id);
                opts.onStarted?.(e.id, enter);
            },
            isCancelled: () => false,
            log: () => {},
        },
    );
    return started;
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-prio-'));

/* two lists as real packs make them: a part a place, named by nothing but its id, among others;
 * and such an outline of each place, then the pictures, which name theirs */
const listing = (parts: Array<{ id: string; locations?: string[] }>) =>
    PLACES.replace(
        /assets: .*,/,
        `assets: ${JSON.stringify(parts.map(made => ({ label: made.id, ...made })))},`,
    );
const BY_ID = [
    { id: 'icons' },
    { id: 'kokiri' },
    { id: 'lake' },
    { id: 'temple' },
    { id: 'chart' },
];
const OUTLINE_THEN_PICTURES = [
    ...['villa', 'chicago', 'rescue'].map(id => ({ id })),
    ...['villa', 'chicago', 'rescue'].map(id => ({ id: `picture.${id}`, locations: [id] })),
];

describe('MAP-651: parts that name no place, told by their own ids', () => {
    it('MAP-651: the player in the third place: its part is built first', async () => {
        const started = await runWithMoves({
            dir: tmp(),
            code: listing(BY_ID),
            firstLocation: 'temple',
        });
        expect(started).toEqual(['temple', 'icons', 'kokiri', 'lake', 'chart']);
    });

    it('MAP-651: a place entered while the build runs is built next, and no part is left out', async () => {
        const moves: Record<string, string> = { kokiri: 'temple', temple: 'lake' };
        const started = await runWithMoves({
            dir: tmp(),
            code: listing(BY_ID),
            firstLocation: 'kokiri',
            onStarted: (id, enter) => {
                const next = moves[id];
                if (next) enter(next);
            },
        });
        expect(started).toEqual(['kokiri', 'temple', 'lake', 'icons', 'chart']);
    });

    it('MAP-651: outlines that name nothing and pictures that do: both of the place come forward, the outline first', async () => {
        const code = listing(OUTLINE_THEN_PICTURES);
        const first = await runWithMoves({ dir: tmp(), code, firstLocation: 'rescue' });
        expect(first.slice(0, 2)).toEqual(['rescue', 'picture.rescue']);
        const moved = await runWithMoves({
            dir: tmp(),
            code,
            onStarted: (id, enter) => {
                if (id === 'villa') enter('rescue');
            },
        });
        expect(moved.slice(0, 3)).toEqual(['villa', 'rescue', 'picture.rescue']);
        expect([...moved].sort()).toEqual(OUTLINE_THEN_PICTURES.map(made => made.id).sort());
    });

    it('MAP-651: a part that builds two places under an id of its own, unnamed, stays where it is listed', async () => {
        const started = await runWithMoves({
            dir: tmp(),
            code: listing(BY_ID),
            firstLocation: 'versus',
        });
        expect(started).toEqual(BY_ID.map(made => made.id));
    });
});

describe('a place entered while the build runs', () => {
    it('MAP-330: the entered place is built next, the part already running finishes first', async () => {
        const started = await runWithMoves({
            dir: tmp(),
            code: PLACES,
            onStarted: (id, enter) => {
                if (id === 'm1') enter('m4');
            },
        });
        expect(started).toEqual(['m1', 'm4', 'm2', 'm3']);
    });

    it("MAP-330: a place whose map is an older version's (its stamp no longer matches) is moved up too", async () => {
        const dir = tmp();
        await runWithMoves({ dir, code: PLACES });
        /* the plugin changed: every part is stale, and the player began outside m1 */
        const started = await runWithMoves({
            dir,
            code: `${PLACES}\n/* version 2 */`,
            firstLocation: 'm1',
            onStarted: (id, enter) => {
                if (id === 'm1') enter('m3');
            },
        });
        expect(started).toEqual(['m1', 'm3', 'm2', 'm4']);
    });

    it('MAP-331: a player moving back and forth builds every part once, none left out', async () => {
        const moves = ['m3', 'm2', 'm3', 'm4', 'm2'];
        const started = await runWithMoves({
            dir: tmp(),
            code: PLACES,
            onStarted: (_id, enter) => {
                const next = moves.shift();
                if (next) enter(next);
            },
        });
        expect([...started].sort()).toEqual(['m1', 'm2', 'm3', 'm4']);
        expect(started).toHaveLength(4);
    });
});
