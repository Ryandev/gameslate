import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { GamePack, InputFile } from '../index.js';
import { guardNotNull } from '../guard.js';
import type { AssetExtractor, GameMemory, GamePlugin } from './contract.js';
import { SandboxDescriptionSchema } from '../sandbox-protocol-schema.js';
import { GameStateSchema, type GameState } from '../types-schema.js';
import { exposeAssetsToHost, exposeToHost, UNREAD_POSITION_LOG } from './sandbox-guest.js';

/* The guest side of the sandbox, run directly: which source starts a session. */

const source = (buildIds: string[], started: string[], name: string): GamePlugin => ({
    gameId: 'oot',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map(buildIds.map(b => [b, { region: b }])),
    executableHints: [],
    createSession: () => {
        started.push(name);
        return { poll: () => null, close: () => undefined };
    },
});

const info = (buildId: string | null) =>
    JSON.stringify({ buildId, commandLine: [], moduleBase: '0' });

afterEach(() => {
    globalThis.__gs = undefined;
    globalThis.__gsHost = undefined;
});

describe('exposeToHost', () => {
    it('starts the source that verified the build when a game has several', () => {
        const started: string[] = [];
        exposeToHost({
            id: 'zelda',
            packs: [],
            sources: [source(['pc-build'], started, 'pc'), source(['CZLE.2'], started, 'n64')],
        });
        globalThis.__gsHost = {
            read: () => undefined,
            isValidRange: () => false,
            resolveSymbol: () => null,
            refreshMappings: () => undefined,
            scan: () => null,
        };
        globalThis.__gs?.createSession('oot', 1, info('CZLE.2'));
        globalThis.__gs?.createSession('oot', 2, info('pc-build'));
        expect(started).toEqual(['n64', 'pc']);
        /* review fix: no verified build means no source, not the first one's offsets */
        expect(() => globalThis.__gs?.createSession('oot', 3, info(null))).toThrow(
            /verified build \(none\)/,
        );
        expect(() => globalThis.__gs?.createSession('oot', 4, info('other'))).toThrow(
            /verified build other/,
        );
    });

    it('describes the counters and flag sets an older wrapper may omit (contract 4)', () => {
        const started: string[] = [];
        const wrapperMayOmit = {
            counters: ['clockMinutes'],
            flagSets: ['owls'],
            flagSetPrefixes: ['chests:'],
        };
        exposeToHost({
            id: 'mm',
            packs: [],
            sources: [{ ...source(['pc-build'], started, 'pc'), wrapperMayOmit }],
        });
        const described = SandboxDescriptionSchema.parse(
            JSON.parse(globalThis.__gs?.describe() ?? 'null'),
        );
        expect(described.sources[0]?.wrapperMayOmit).toEqual(wrapperMayOmit);
    });

    it('forwards memory.log to __gsHost.log when present', () => {
        const logged: Array<[number, string]> = [];
        exposeToHost({
            id: 'ys',
            packs: [],
            sources: [
                {
                    gameId: 'ys',
                    stateSchemaVersion: 2,
                    capabilities: [],
                    supportedBuildIds: new Map([['NYSE.0', { region: 'us' }]]),
                    executableHints: [],
                    createSession: mem => ({
                        poll: () => {
                            mem.log?.('unknown mode 0x7f');
                            return null;
                        },
                        close: () => undefined,
                    }),
                },
            ],
        });
        globalThis.__gsHost = {
            read: () => undefined,
            isValidRange: () => false,
            resolveSymbol: () => null,
            refreshMappings: () => undefined,
            scan: () => null,
            log: (h, msg) => logged.push([h, msg]),
        };
        globalThis.__gs?.createSession('ys', 9, info('NYSE.0'));
        globalThis.__gs?.poll(9);
        expect(logged).toEqual([[9, 'unknown mode 0x7f']]);
    });
});

describe('memory.readMany and memory.mono', () => {
    const memoryWith = (host: Partial<NonNullable<typeof globalThis.__gsHost>>): GameMemory => {
        const got: GameMemory[] = [];
        exposeToHost({
            id: 'u',
            packs: [],
            sources: [
                {
                    ...source(['b'], [], 'u'),
                    createSession: mem => (got.push(mem), { poll: () => null, close: () => {} }),
                },
            ],
        });
        globalThis.__gsHost = {
            read: () => undefined,
            isValidRange: () => false,
            resolveSymbol: () => null,
            refreshMappings: () => undefined,
            scan: () => null,
            ...host,
        };
        globalThis.__gs?.createSession('oot', 5, info('b'));
        const [memory] = got;
        guardNotNull(memory, 'the session started');
        return memory;
    };

    it('MONO-13: readMany gives the bytes of each address in order, null for one unread', () => {
        const calls: Array<[number, bigint[], number]> = [];
        const memory = memoryWith({
            readMany: (h, addresses, n) => {
                calls.push([h, [...new BigUint64Array(addresses)], n]);
                return Uint8Array.from([1, 0, 1, 7, 8, 0, 0, 9, 10]).buffer;
            },
        });
        const read = memory.readMany?.([0x10n, 0x20n, 0xffffffffff600000n], 2);
        expect(read?.map(b => b && [...b.data])).toEqual([[7, 8], null, [9, 10]]);
        expect(calls).toEqual([[5, [0x10n, 0x20n, 0xffffffffff600000n], 2]]);
        expect(memory.readMany?.([], 2)).toEqual([]);
        expect(calls).toHaveLength(1);
    });

    it('mono.find passes the query and checks the answer', () => {
        const answers = ['{"kind":"waiting","for":["Hero to be used"]}', '{"kind":"found"}'];
        const asked: string[] = [];
        const memory = memoryWith({
            findMono: (_h, query) => (asked.push(query), answers.shift() ?? ''),
        });
        const query = { hero: { assembly: 'Game', name: 'Hero' } };
        expect(memory.mono?.find(query)).toEqual({ kind: 'waiting', for: ['Hero to be used'] });
        expect(asked).toEqual([JSON.stringify(query)]);
        expect(() => memory.mono?.find(query)).toThrow();
    });

    it('has neither on a core before sdk 0.29.0', () => {
        const memory = memoryWith({});
        expect([typeof memory.readMany, typeof memory.mono]).toEqual(['undefined', 'undefined']);
    });
});

describe('MAP-11: a position that reads as NaN while the game loads', () => {
    const reading = (over: Partial<GameState>): GameState => ({
        phase: 'in_stage',
        provenance: { source: 'ram', asOf: 0 },
        locationId: 'hyrule_field',
        position: { x: 1, y: 2, z: 3, headingDeg: 90 },
        objectives: {},
        flags: {},
        counters: { hearts: 3 },
        ...over,
    });
    const polled = (state: GameState): unknown => {
        exposeToHost({
            id: 'zelda',
            packs: [],
            sources: [
                {
                    ...source(['CZLE.2'], [], 'n64'),
                    createSession: () => ({ poll: () => state, close: () => undefined }),
                },
            ],
        });
        globalThis.__gsHost = {
            read: () => undefined,
            isValidRange: () => false,
            resolveSymbol: () => null,
            refreshMappings: () => undefined,
            scan: () => null,
        };
        globalThis.__gs?.createSession('oot', 1, info('CZLE.2'));
        return JSON.parse(globalThis.__gs?.poll(1) ?? 'null');
    };
    const at = (x: number, headingDeg = 0) => ({ x, y: 0, z: 0, headingDeg });

    it.each<[string, GameState['position'], GameState['position']]>([
        ['a NaN coordinate is no position', at(NaN), null],
        ['a NaN heading is no position', at(1, NaN), null],
        ['an infinite coordinate is no position', at(Infinity), null],
        ['a real position is kept', at(1, 45), at(1, 45)],
        ['no position stays none', null, null],
    ])('%s, and the rest of the reading is kept', (_name, position, want) => {
        const out = GameStateSchema.parse(polled(reading({ position })));
        expect(out.position).toEqual(want);
        expect(out.counters).toEqual({ hearts: 3 });
    });

    it('says so in the log once a session, not on every poll', () => {
        const positions = [at(NaN), at(NaN), at(1), at(NaN)];
        const logged: string[] = [];
        exposeToHost({
            id: 'zelda',
            packs: [],
            sources: [
                {
                    ...source(['CZLE.2'], [], 'n64'),
                    createSession: () => ({
                        poll: () => reading({ position: positions.shift() ?? null }),
                        close: () => undefined,
                    }),
                },
            ],
        });
        globalThis.__gsHost = {
            read: () => undefined,
            isValidRange: () => false,
            resolveSymbol: () => null,
            refreshMappings: () => undefined,
            scan: () => null,
            /* drops a line the same as the last, as the real host does (live-sandbox.ts) */
            log: (_h, msg) => {
                if (msg !== logged.at(-1)) logged.push(msg);
            },
        };
        globalThis.__gs?.createSession('oot', 2, info('CZLE.2'));
        for (let i = 0; i < 4; i++) globalThis.__gs?.poll(2);
        expect(logged).toEqual([UNREAD_POSITION_LOG]);
    });

    it.each<[string, Partial<GameState>]>([
        ['an enemy at NaN', { enemies: [{ id: 'e', label: 'Keese', x: NaN, y: 0, z: 0 }] }],
    ])('still refuses %s', (_name, over) => {
        expect(GameStateSchema.safeParse(polled(reading(over))).success).toBe(false);
    });
});

describe('views', () => {
    const state = JSON.stringify({ phase: 'in_stage', locationId: 'here' });
    const titled = (): GamePack => ({
        id: 'sm',
        title: 'Stars',
        world: { unitsPerMeter: 1 },
        catalogue: {
            items: [],
            counters: [],
            flagSets: [],
            inventoryLayouts: [],
            missions: [{ id: 's1', title: 'Star 1', group: 'main', done: { flag: 'a' } }],
            collectibles: [],
            reference: [],
            chips: [],
            pinRules: [],
        },
        describeState: (_s, c) => [c?.missionTitle('s1') ?? 'no context'],
    });
    const facts = (json: string) =>
        z.object({ facts: z.array(z.string()) }).parse(JSON.parse(json)).facts;

    it("hands the pack's code the labels the core sent", () => {
        exposeToHost({ id: 'n64', packs: [titled()], sources: [] });
        const out = globalThis.__gs?.views('sm', state, JSON.stringify({ s1: 'Lantern Peak' }));
        expect(facts(out ?? '')).toEqual(['Lantern Peak']);
    });

    /* a core before sdk 0.3.31 sends no labels: its app shows the catalogue titles too */
    it("uses the catalogue's titles when the core sends no labels", () => {
        exposeToHost({ id: 'n64', packs: [titled()], sources: [] });
        expect(facts(globalThis.__gs?.views('sm', state) ?? '')).toEqual(['Star 1']);
    });

    it("MISSIONS-32: hands the pack's code the location names the core sent", () => {
        const named: GamePack = {
            ...titled(),
            describeState: (_s, c) => [c?.locationName('map07') ?? 'no name'],
        };
        exposeToHost({ id: 'n64', packs: [named], sources: [] });
        const names = JSON.stringify({ map07: 'Central Processing' });
        const out = globalThis.__gs?.views('sm', state, undefined, names);
        expect(facts(out ?? '')).toEqual(['Central Processing']);
        expect(facts(globalThis.__gs?.views('sm', state) ?? '')).toEqual(['no name']);
    });

    it('MISSIONS-32: refuses location names that are not text', () => {
        exposeToHost({ id: 'n64', packs: [titled()], sources: [] });
        expect(() =>
            globalThis.__gs?.views('sm', state, undefined, JSON.stringify({ map07: 3 })),
        ).toThrow(/location names that are not text/);
    });

    it('refuses labels that are not text', () => {
        exposeToHost({ id: 'n64', packs: [titled()], sources: [] });
        expect(() => globalThis.__gs?.views('sm', state, JSON.stringify({ s1: 3 }))).toThrow(
            /not text/,
        );
        expect(() => globalThis.__gs?.views('sm', state, '["x"]')).toThrow(/not text/);
        expect(() => globalThis.__gs?.views('sm', state, 'null')).toThrow(/not text/);
    });
});

describe('exposeAssetsToHost', () => {
    afterEach(() => {
        globalThis.__gsAssets = undefined;
        globalThis.__gsAssetsHost = undefined;
    });

    it('hands an extractor the same file object for the same input, so its caches hit', () => {
        const seen: InputFile[] = [];
        const extractor: AssetExtractor = {
            listAssets: () => ({ assets: [], notes: [] }),
            buildAsset: (_id, files) => {
                seen.push(...files);
                return [];
            },
        };
        exposeAssetsToHost({ id: 'n64', extractors: new Map([['g', () => extractor]]) });
        globalThis.__gsAssetsHost = { inputRead: () => new ArrayBuffer(0), emitBinary: () => 0 };
        const rom = (handle: number, name: string) => JSON.stringify([{ handle, name, size: 16 }]);
        globalThis.__gsAssets?.buildAsset('g', 'a', rom(1, 'game.z64'));
        globalThis.__gsAssets?.buildAsset('g', 'b', rom(1, 'game.z64'));
        globalThis.__gsAssets?.buildAsset('g', 'c', rom(2, 'game.z64'));
        globalThis.__gsAssets?.buildAsset('g', 'd', rom(1, 'other.z64'));
        const [first, again, otherHandle, otherName] = seen;
        expect(again).toBe(first);
        expect(otherHandle).not.toBe(first);
        expect(otherName).not.toBe(first);
        expect(otherName?.name).toBe('other.z64');
    });

    it('MAP-75: sends a drawing’s heights across as binary data, with the rest of the drawing', () => {
        const heights = new Uint8Array([1, 2, 3, 4]);
        const extractor: AssetExtractor = {
            listAssets: () => ({ assets: [], notes: [] }),
            buildAsset: () => [
                {
                    kind: 'floorplan',
                    id: 'act1',
                    drawing: {
                        width: 5,
                        height: 6,
                        layers: [],
                        heights: { data: heights, reach: 900 },
                    },
                },
                { kind: 'floorplan', id: 'plain', drawing: { width: 5, height: 6, layers: [] } },
            ],
        };
        exposeAssetsToHost({ id: 'dc', extractors: new Map([['g', () => extractor]]) });
        const sent: ArrayBuffer[] = [];
        globalThis.__gsAssetsHost = {
            inputRead: () => new ArrayBuffer(0),
            emitBinary: data => sent.push(data) + 6,
        };
        const wire: unknown = JSON.parse(globalThis.__gsAssets?.buildAsset('g', 'a', '[]') ?? '');
        expect(wire).toEqual([
            {
                kind: 'floorplan',
                id: 'act1',
                drawing: { width: 5, height: 6, layers: [], heights: { data: 7, reach: 900 } },
            },
            { kind: 'floorplan', id: 'plain', drawing: { width: 5, height: 6, layers: [] } },
        ]);
        expect(sent.map(b => [...new Uint8Array(b)])).toEqual([[1, 2, 3, 4]]);
    });
});
