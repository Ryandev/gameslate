import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GamePack, GameState } from '@mabelguide/sdk';
import { packRoutes } from '../http/pack-routes.js';
import { NO_MISSION_LABELS } from './mission-labels.js';
import { packsSource, type PackAnswer, type PackSource } from './pack-source.js';
import { PackCatalog } from './pack-views.js';

const packOf = (id: string, extra: Partial<GamePack> = {}): GamePack => ({
    id,
    title: id,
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
    describeState: () => [`${id} fact`],
    ...extra,
});

const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'field',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    counters: {},
};

/* a source that opens a game when asked, and counts the asks */
function countingSource(answer: (gameId: string) => PackAnswer, games: string[]) {
    const asked: string[] = [];
    const source: PackSource = {
        lists: gameId => games.includes(gameId),
        ask: gameId => {
            asked.push(gameId);
            return answer(gameId);
        },
    };
    return { source, asked };
}

const pack = (gameId: string): PackAnswer => {
    const written = packOf(gameId);
    return { kind: 'pack', written, resolved: written };
};

const catalogOver = (source: PackSource, providers: [string, string][] = []) =>
    new PackCatalog(
        source,
        [],
        NO_MISSION_LABELS,
        new Map(providers.map(([g, id]) => [g, { id, version: '1.0.0' }])),
    );

afterEach(() => vi.restoreAllMocks());

describe('a pack is asked for only when a caller needs it', () => {
    it('whether a game has a pack, and which plugin gives it, open nothing', () => {
        const { source, asked } = countingSource(pack, ['a', 'b']);
        const catalog = catalogOver(source, [['a', 'p']]);
        for (let i = 0; i < 5; i++) {
            expect(catalog.provides('a')).toBe(true);
            expect(catalog.provides('zzz')).toBe(false);
            expect(catalog.findProvider('a')).toEqual({ id: 'p', version: '1.0.0' });
        }
        expect(asked).toEqual([]);
    });

    it.each([
        ['its data for the page', (c: PackCatalog) => c.findData('a')],
        ['its catalogue', (c: PackCatalog) => c.findCatalogue('a')],
        ['its views', (c: PackCatalog) => c.viewsMessage('a', state)],
    ])('%s is a call that asks, and only for that game', (_name, call) => {
        const { source, asked } = countingSource(pack, ['a', 'b']);
        expect(call(catalogOver(source))).toBeTruthy();
        expect(asked).toEqual(['a']);
    });

    it('a game the source does not list is never asked for', () => {
        const { source, asked } = countingSource(pack, ['a']);
        const catalog = catalogOver(source);
        expect(catalog.findData('x')).toBeUndefined();
        expect(catalog.findCatalogue('x')).toBeUndefined();
        expect(catalog.viewsMessage('x', state)).toBeNull();
        expect(catalog.unreadableReason('x')).toBeUndefined();
        expect(asked).toEqual([]);
    });
});

describe('a game is asked for once while the catalogue lives', () => {
    it('forty games asked for in turn, three times over, are forty asks', () => {
        const games = Array.from({ length: 40 }, (_, i) => `g${i}`);
        const { source, asked } = countingSource(pack, games);
        const catalog = catalogOver(source);
        for (let round = 0; round < 3; round++) {
            for (const g of games) {
                expect(catalog.findData(g)?.id).toBe(g);
                expect(catalog.findCatalogue(g)).toBeDefined();
                expect(catalog.viewsMessage(g, state)).not.toBeNull();
            }
        }
        expect(asked).toEqual(games);
    });

    it('a new catalogue, as a reload makes, asks again', () => {
        const { source, asked } = countingSource(pack, ['a']);
        catalogOver(source).findData('a');
        catalogOver(source).findData('a');
        expect(asked).toEqual(['a', 'a']);
    });
});

describe('a game whose pack could not be read says so, once', () => {
    const unreadable = (): PackAnswer => ({ kind: 'unreadable', reason: 'the file is gone' });

    it('asked for ten times, it is asked of the source once and logged once', () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { source, asked } = countingSource(unreadable, ['a']);
        const catalog = catalogOver(source);
        for (let i = 0; i < 10; i++) {
            expect(catalog.findData('a')).toBeUndefined();
            expect(catalog.findCatalogue('a')).toBeUndefined();
            expect(catalog.viewsMessage('a', state)).toBeNull();
            expect(catalog.unreadableReason('a')).toBe('the file is gone');
        }
        expect(asked).toEqual(['a']);
        expect(err.mock.calls.map(c => String(c[0]))).toEqual([
            "[plugins] a: pack couldn't be read: the file is gone",
        ]);
    });

    it("one game's failure leaves another's pack as it was", () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { source } = countingSource(
            g => (g === 'bad' ? unreadable() : pack(g)),
            ['bad', 'ok'],
        );
        const catalog = catalogOver(source);
        expect(catalog.findData('bad')).toBeUndefined();
        expect(catalog.findData('ok')?.id).toBe('ok');
    });

    describe('the page', () => {
        let server: http.Server | undefined;
        afterEach(() => new Promise<void>(r => (server ? server.close(() => r()) : r())));

        async function get(catalog: PackCatalog, game: string) {
            const [route] = packRoutes(catalog);
            server = http.createServer((req, res) => route?.handle(req, res, game));
            await new Promise<void>(r => server?.listen(0, '127.0.0.1', r));
            const address = server.address();
            const port = typeof address === 'object' && address ? address.port : 0;
            return new Promise<{ status: number; body: string }>((resolve, reject) => {
                http.get({ port, host: '127.0.0.1', path: `/api/packs/${game}` }, res => {
                    let body = '';
                    res.on('data', (c: Buffer) => (body += c.toString('utf8')));
                    res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
                }).on('error', reject);
            });
        }

        it('answers 503 at once, with none of the reason, for an unreadable pack', async () => {
            vi.spyOn(console, 'error').mockImplementation(() => {});
            const { source } = countingSource(
                () => ({ kind: 'unreadable', reason: 'SECRET plugin text' }),
                ['a'],
            );
            const answer = await get(catalogOver(source), 'a');
            expect(answer.status).toBe(503);
            expect(answer.body).toBe(JSON.stringify({ error: "The pack of a couldn't be read" }));
        });

        it('a game no plugin lists is still 404', async () => {
            const { source } = countingSource(pack, ['a']);
            expect((await get(catalogOver(source), 'zzz')).status).toBe(404);
        });
    });
});

describe('the one-file plugins answer at once from what they loaded', () => {
    it('a pack with unresolvable named conditions is not listed, and logged', () => {
        const err = vi.spyOn(console, 'error').mockImplementation(() => {});
        const bad = packOf('bad', {
            catalogue: { ...packOf('bad').catalogue, conditions: { loop: { ref: 'loop' } } },
        });
        const source = packsSource([packOf('good'), bad]);
        expect(source.lists('good')).toBe(true);
        expect(source.lists('bad')).toBe(false);
        expect(err.mock.calls.map(c => String(c[0]))).toEqual([
            expect.stringContaining('[plugins] bad: pack left out: '),
        ]);
    });

    it('a catalogue made from packs answers as it did, and asks nothing else', () => {
        const catalog = new PackCatalog([packOf('a')], [], NO_MISSION_LABELS, new Map());
        expect(catalog.provides('a')).toBe(true);
        expect(catalog.findData('a')?.id).toBe('a');
        expect(catalog.unreadableReason('a')).toBeUndefined();
    });

    it('asking the source for a game it does not list throws', () => {
        expect(() => packsSource([packOf('a')]).ask('b')).toThrow(/no loaded plugin has a pack/);
    });
});
