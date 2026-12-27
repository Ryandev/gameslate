import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import {
    packToData,
    spoilerKey,
    packViewsFor,
    type GameManifest,
    type GamePack,
    type GameState,
} from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { buildSpoilerSafeSystemPrompt } from './system-prompt.js';
import { collectiblePinOnMap } from '../chat/nudge.js';
import { oneLayerMap, packData, pin } from '../testing/fixtures.js';
import { section } from '../testing/promptState.js';
import { scopeAt } from '../testing/spoilers.js';
import { categoryShownForCase, PIN_CATEGORY_CASES } from '../testing/pinCategoryCases.js';

/* The AI prompt over a made-up pack and its registry data, shaped as the daemon serves them. */
const base = packData({
    counters: [
        { id: 'healthPct', label: 'Health', role: 'health', max: 100, format: 'percent' },
        { id: 'rupees', label: 'Rupees' },
        { id: 'walletTier', label: 'Wallet', display: { '0': '99', '1': '200', '2': '500' } },
        { id: 'smallKeys', label: 'Small Keys', role: 'keys' },
    ],
    variants: [
        { id: 'vanilla', label: 'Vanilla' },
        { id: 'randomizer', label: 'Randomizer', shuffled: true },
    ],
});
const testPack: GamePack = {
    ...base,
    world: { unitsPerMeter: 50 },
    describeState: s => [`Wallet tier ${s.counters?.walletTier ?? '?'}`],
};
const testData = packToData(testPack);

const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    locations: { town: { name: 'Town' } },
    items: {},
};
const state: GameState = {
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'town',
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    counters: { rupees: 95, walletTier: 1, smallKeys: 1, healthPct: 75 },
};
const liveState = (prompt: string) =>
    JSON.parse(section(prompt, 'LIVE_STATE')) as {
        counters: Record<string, string>;
        inventory: unknown;
        stageObjectives: { id: string; detail?: string; status: string }[];
        allObjectivesStatus: Record<string, string>;
    };

describe('system prompt live state', () => {
    const base = {
        manifest,
        hintGraph: null,
        state,
        recentEvents: [],
        maxTier: 2 as const,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
    };

    /* Regression: counters were read only from the old `stats` bag under Zelda names, so packs
     * streaming `counters` showed the model no rupees, keys or wallet at all. */
    it("labels v2 counters with the pack's catalogue names and display text", () => {
        const { counters } = liveState(buildSpoilerSafeSystemPrompt({ ...base, pack: testData }));
        expect(counters).toMatchObject({ Health: '75%', Rupees: '95', Wallet: '200' });
        expect(Object.keys(counters).length).toBeGreaterThan(2);
    });

    it("passes the pack's facts about the state, computed as the daemon does", () => {
        const facts = packViewsFor(testPack, state, {}).facts;
        const prompt = buildSpoilerSafeSystemPrompt({
            ...base,
            pack: testData,
            progressFacts: facts,
        });
        expect(facts.length).toBeGreaterThan(0);
        expect(prompt).toContain(JSON.stringify(facts[0]));
    });

    it("tells the AI items are shuffled only when the pack's declared variant says so", () => {
        const prompt = (variant: string) =>
            buildSpoilerSafeSystemPrompt({
                ...base,
                state: { ...state, variant },
                pack: testData,
            });
        expect(prompt('randomizer')).toContain(
            'SHUFFLED_ITEMS_NOTE: the game is played in a variant',
        );
        expect(JSON.parse(section(prompt('randomizer'), 'GAME'))).toEqual({
            title: 'Game',
            variant: 'Randomizer',
        });
        expect(prompt('vanilla')).not.toContain('SHUFFLED_ITEMS_NOTE');
        expect(JSON.parse(section(prompt('vanilla'), 'GAME'))).toEqual({ title: 'Game' });
        /* Pack not loaded yet: unknown, so no claim either way. */
        expect(
            buildSpoilerSafeSystemPrompt({ ...base, state: { ...state, variant: 'vanilla' } }),
        ).not.toContain('SHUFFLED_ITEMS_NOTE');
    });

    it('tells the AI an unread inventory is unknown, not empty', () => {
        const inventoryOf = (s: GameState) =>
            liveState(buildSpoilerSafeSystemPrompt({ ...base, state: s })).inventory;
        const { inventory: _read, ...unread } = state;
        expect(inventoryOf(state)).toEqual([]);
        expect(inventoryOf(unread)).toBe('not read right now (unknown, not empty)');
    });

    it("tells the AI an objective only items complete is unknown while the inventory isn't read", () => {
        const withLamp: GameManifest = {
            ...manifest,
            locations: {
                town: {
                    name: 'Town',
                    objectives: [{ id: 'light', label: 'Light it', completedByItems: ['lamp'] }],
                },
            },
        };
        const { inventory: _read, ...unread } = state;
        const statusOf = (s: GameState) =>
            liveState(buildSpoilerSafeSystemPrompt({ ...base, manifest: withLamp, state: s }))
                .stageObjectives[0]?.status;
        expect(statusOf(state)).toBe('incomplete');
        expect(statusOf(unread)).toBe('unknown');
    });

    it("lists the game's objectives its items decide, wherever they are, beside the state's own", () => {
        const elsewhere: GameManifest = {
            ...manifest,
            locations: {
                town: { name: 'Town', objectives: [{ id: 'boss', label: 'Beat the boss' }] },
                cave: {
                    name: 'Cave',
                    objectives: [{ id: 'light', label: 'Light it', completedByItems: ['lamp'] }],
                },
            },
        };
        const allOf = (s: GameState) =>
            liveState(buildSpoilerSafeSystemPrompt({ ...base, manifest: elsewhere, state: s }))
                .allObjectivesStatus;
        const { inventory: _read, ...unread } = state;
        const reported = { ...state, objectives: { boss: 'failed' as const } };
        expect(allOf({ ...state, inventory: ['lamp'] })).toEqual({ light: 'complete' });
        /* CHAT-08: the state's own status for an objective the registry names */
        expect(allOf(reported)).toEqual({ boss: 'failed', light: 'incomplete' });
        expect(allOf(unread)).toEqual({ light: 'unknown' });
    });

    it("MISSIONS-25: tells the AI an objective only flags complete is unknown while its flags aren't streamed", () => {
        const doom: GameManifest = {
            ...manifest,
            locations: {
                town: {
                    name: 'Town',
                    objectives: [{ id: 'exit', label: 'Exit', completedByFlags: ['town.done'] }],
                },
                cave: {
                    name: 'Cave',
                    objectives: [{ id: 'far', label: 'Far', completedBy: { flag: 'cave.done' } }],
                },
            },
        };
        const live = (s: GameState) =>
            liveState(buildSpoilerSafeSystemPrompt({ ...base, manifest: doom, state: s }));
        expect(live(state).allObjectivesStatus).toEqual({ exit: 'unknown', far: 'unknown' });
        expect(live(state).stageObjectives[0]?.status).toBe('unknown');
        const streamed = { ...state, flags: { 'town.done': false, 'cave.done': true } };
        /* a flag the plugin streams save-wide decides an objective of another place too */
        expect(live(streamed).allObjectivesStatus).toEqual({ exit: 'incomplete', far: 'complete' });
    });

    it("MISSIONS-28: gives the AI an objective's detail beside its label", () => {
        const detailed: GameManifest = {
            ...manifest,
            locations: {
                town: {
                    name: 'Town',
                    objectives: [
                        { id: 'a', label: 'A', detail: 'Behind the blue door.' },
                        { id: 'b', label: 'B' },
                    ],
                },
            },
        };
        const stage = liveState(
            buildSpoilerSafeSystemPrompt({ ...base, manifest: detailed, state }),
        ).stageObjectives;
        expect(stage.find(o => o.id === 'a')?.detail).toBe('Behind the blue door.');
        expect(stage.find(o => o.id === 'b')).not.toHaveProperty('detail');
    });

    /* a variant the pack doesn't declare (or no pack yet): items may be shuffled, so a held item
     * proves nothing either way */
    it('reads item-decided objectives as unknown while shuffling is unknown', () => {
        const withLamp: GameManifest = {
            ...manifest,
            locations: {
                town: {
                    name: 'Town',
                    objectives: [{ id: 'light', label: 'Light it', completedByItems: ['lamp'] }],
                },
            },
        };
        const live = (s: GameState) =>
            liveState(buildSpoilerSafeSystemPrompt({ ...base, manifest: withLamp, state: s }));
        const unsure = { ...state, inventory: ['lamp'], variant: 'mystery' };
        expect(live(unsure).allObjectivesStatus).toEqual({ light: 'unknown' });
        expect(live(unsure).stageObjectives[0]?.status).toBe('unknown');
        expect(live({ ...state, inventory: ['lamp'] }).allObjectivesStatus).toEqual({
            light: 'complete',
        });
    });

    /* A counter is only readable through the catalogue that names it and says how to show it. */
    it('without a pack, no counters are shown', () => {
        expect(liveState(buildSpoilerSafeSystemPrompt(base)).counters).toEqual({});
    });
});

describe('system prompt map pins', () => {
    const base = {
        manifest,
        hintGraph: null,
        state,
        recentEvents: [],
        maxTier: 2 as const,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
    };
    const pin = {
        id: 'secret_86',
        label: 'Secret',
        world: [10, 0, 20] as [number, number, number],
        context: 'Secret 2 of 3 on this map (sector 86). Through a hidden door.',
    };

    it("tells the AI the tapped pin's own map data, so it can tell similar pins apart", () => {
        const prompt = buildSpoilerSafeSystemPrompt({ ...base, focusedLandmark: pin });
        expect(JSON.parse(section(prompt, 'FOCUSED_PIN'))).toEqual({
            id: 'secret_86',
            label: 'Secret',
            coords: [10, 0, 20],
            context: 'Secret 2 of 3 on this map (sector 86). Through a hidden door.',
        });
        expect(prompt).toContain('Its "context", when present, is the game\'s own map data');
    });

    it("states the compass the pack's coordinates use", () => {
        const doomLike = {
            ...testData,
            world: { unitsPerMeter: 32, northIsPositiveZ: true },
        };
        expect(buildSpoilerSafeSystemPrompt({ ...base, pack: doomLike })).toContain(
            'Z (North+ / South-)',
        );
        expect(buildSpoilerSafeSystemPrompt({ ...base, pack: testData })).toContain(
            'Z (South+ / North-)',
        );
    });
});

describe('system prompt style', () => {
    it('tells the AI to describe places by landmarks, never by coordinates', () => {
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        expect(prompt).toContain('Never read coordinates out to the player');
    });
});

describe('system prompt pin links', () => {
    it("gives the AI a pin's links and tells it to follow them to what opens it", () => {
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
            focusedLandmark: {
                id: 'door_12',
                label: 'Secret Door',
                world: [0, 0, 0],
                links: [{ label: 'Opened by', to: 'switch_40' }],
            },
        });
        expect(JSON.parse(section(prompt, 'FOCUSED_PIN')).links).toEqual([
            { label: 'Opened by', to: 'switch_40' },
        ]);
        expect(prompt).toContain('follow its links to the pin that does it');
    });
});

describe('system prompt pins skip a category the player does not show', () => {
    it.each(PIN_CATEGORY_CASES)('$name: listed $offered', c => {
        const cache = pin('supply_cache', { kind: 'poi', ...c.category });
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: {
                ...manifest,
                locations: { town: { name: 'Town', map: oneLayerMap([cache]) } },
            },
            hintGraph: null,
            state,
            recentEvents: [],
            maxTier: 2,
            categoryShown: categoryShownForCase(c),
            spoilers: EVERYTHING_SCOPE,
        });
        expect(prompt.includes('"supply_cache"')).toBe(c.offered);
    });
});

describe('system prompt pins carry the kind the map draws them as', () => {
    /* Regression: a kind-less pin was listed as a poi whatever the map drew it as */
    it('lists a kind-less pin waiting on an objective as an objective, a spoiler-free one as an entry', () => {
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: {
                ...manifest,
                locations: {
                    town: {
                        name: 'Town',
                        objectives: [{ id: 'ring_bell', label: 'Ring the bell' }],
                        map: oneLayerMap([
                            pin('bell', { requiresObjective: 'ring_bell' }),
                            pin('gate', { spoilerFree: true }),
                        ]),
                    },
                },
            },
            hintGraph: null,
            state,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        const pins = JSON.parse(section(prompt, 'MAP_LANDMARKS')) as Array<{
            id: string;
            kind: string;
        }>;
        expect(pins.find(p => p.id === 'bell')?.kind).toBe('objective');
        expect(pins.find(p => p.id === 'gate')?.kind).toBe('entry');
    });
});

/* SPOILERS-37: the chat is given a counter only as Items would draw it. */
describe('SPOILERS-37: the prompt names no counter its reveal keeps back', () => {
    const secretPack = packData({
        counters: [
            { id: 'rupees', label: 'Rupees' },
            { id: 'wins', label: 'Zorblax wins', revealWhen: { flag: 'zorblax_unlocked' } },
        ],
    });
    const countersAt = (
        level: 'found' | 'left' | 'all',
        over: Partial<GameState>,
        reveals: string[] = [],
    ) => {
        const s: GameState = { ...state, counters: { rupees: 95, wins: 0 }, ...over };
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state: s,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt(level, { state: s, catalogue: secretPack.catalogue, reveals }),
            pack: secretPack,
        });
        return { counters: liveState(prompt).counters, prompt };
    };

    it.each<['found' | 'left']>([['found'], ['left']])(
        'at level %s leaves out a counter whose reveal does not hold, at nought',
        level => {
            const { counters, prompt } = countersAt(level, {});
            expect(counters).toEqual({ Rupees: '95' });
            expect(prompt).not.toContain('Zorblax');
        },
    );

    it('gives it once its reveal holds, its value is above nought, or it was revealed', () => {
        expect(countersAt('left', { flags: { zorblax_unlocked: true } }).counters).toHaveProperty(
            ['Zorblax wins'],
            '0',
        );
        expect(countersAt('left', { counters: { rupees: 95, wins: 2 } }).counters).toHaveProperty(
            ['Zorblax wins'],
            '2',
        );
        expect(countersAt('left', {}, [spoilerKey.counter('wins')]).counters).toHaveProperty([
            'Zorblax wins',
        ]);
    });

    it('gives every counter at level 3', () => {
        expect(countersAt('all', {}).counters).toHaveProperty(['Zorblax wins'], '0');
    });
});

/* SPOILERS-36: the chat is never told a floor the Map leaves out. */
describe('SPOILERS-36: the prompt names no floor its reveal keeps back', () => {
    const secret = 'Secret stage';
    const floorMap = () => {
        const [main] = oneLayerMap([pin('mainpin', { spoilerFree: true })]).layers;
        const [bonus] = oneLayerMap([pin('bonuspin', { spoilerFree: true })], 'bonus').layers;
        if (!main || !bonus) throw new Error('no layer');
        return {
            ...oneLayerMap([]),
            layers: [
                { ...main, id: 'main', name: 'Main stage', priority: 1 },
                { ...bonus, name: secret, priority: 0, revealWhen: { flag: 'unlocked' } as const },
            ],
        };
    };
    const promptAt = (level: 'found' | 'left' | 'all', flags: Record<string, boolean>) => {
        const s: GameState = {
            ...state,
            flags,
            npcs: [{ id: 'guard', label: 'Guard', x: 0, y: 0, z: 0 }],
        };
        return buildSpoilerSafeSystemPrompt({
            manifest: { ...manifest, locations: { town: { name: 'Town', map: floorMap() } } },
            hintGraph: null,
            state: s,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt(level, { state: s }),
            customPinsForGame: [
                {
                    id: 'mine',
                    label: 'My note',
                    locationId: 'town',
                    layerId: 'bonus',
                    world: [0, 0, 0],
                    u: 0,
                    v: 0,
                    createdAt: 0,
                },
            ],
        });
    };
    const landmarks = (prompt: string) =>
        JSON.parse(section(prompt, 'MAP_LANDMARKS')) as Array<{ id: string; floor: string }>;

    it.each<['found' | 'left']>([['found'], ['left']])(
        'at level %s leaves a withheld floor out of pins, NPCs and notes',
        level => {
            const prompt = promptAt(level, {});
            expect(prompt).not.toContain(secret);
            const pins = landmarks(prompt);
            expect(pins.map(p => p.id)).not.toContain('bonuspin');
            expect(pins.find(p => p.id === 'mainpin')?.floor).toBe('Main stage');
            expect(pins.find(p => p.id === 'mine')?.floor).toBe('');
            expect(pins.find(p => p.id === 'guard')?.floor).toBe('');
        },
    );

    it('names the floor once its reveal holds, and at level 3', () => {
        expect(landmarks(promptAt('left', { unlocked: true })).map(p => p.floor)).toContain(secret);
        expect(landmarks(promptAt('all', {})).map(p => p.floor)).toContain(secret);
    });
});

/* SPOILERS-37: a counter in a row Items masks or leaves out isn't named either. */
describe('SPOILERS-37: the prompt names no counter whose only row is kept back', () => {
    const rowPack = (rowReveal: boolean) =>
        packData({
            counters: [{ id: 'wins', label: 'Zorblax wins', revealWhen: { flag: 'seen' } }],
            inventoryLayouts: [
                {
                    kind: 'counters',
                    id: 'secrets',
                    title: 'Secrets',
                    counters: ['wins'],
                    ...(rowReveal ? { revealWhen: { flag: 'unlocked' } } : {}),
                },
            ],
        });
    const prompt = (pack: ReturnType<typeof rowPack>, flags: Record<string, boolean>) => {
        const s: GameState = { ...state, flags: { seen: true, ...flags }, counters: { wins: 0 } };
        return buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state: s,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt('left', { state: s, catalogue: pack.catalogue }),
            pack,
        });
    };

    it('leaves the counter out while its row is gated, though its own reveal holds', () => {
        expect(liveState(prompt(rowPack(true), {})).counters).toEqual({});
        expect(prompt(rowPack(true), {})).not.toContain('Zorblax');
    });

    it('gives it once the row is drawn, or where no row gates it', () => {
        expect(liveState(prompt(rowPack(true), { unlocked: true })).counters).toEqual({
            'Zorblax wins': '0',
        });
        expect(liveState(prompt(rowPack(false), {})).counters).toEqual({ 'Zorblax wins': '0' });
    });
});

/* SPOILERS-40, SPOILERS-41: a counter's reveal sees the catalogue's missions; the ones kept back
 * are counted at level 2. */
describe('SPOILERS-40, SPOILERS-41: counters the prompt keeps back', () => {
    const pack = packData({
        counters: [
            { id: 'rupees', label: 'Rupees' },
            { id: 'wins', label: 'Zorblax wins', revealWhen: { mission: 'rescue' } },
            { id: 'losses', label: 'Zorblax losses', revealWhen: { flag: 'never' } },
        ],
        missions: [{ id: 'rescue', title: 'Rescue', group: 'main', done: { flag: 'rescued' } }],
    });
    const promptAt = (level: 'found' | 'left' | 'all', flags: Record<string, boolean>) => {
        const s: GameState = { ...state, flags, counters: { rupees: 5, wins: 0, losses: 0 } };
        return buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state: s,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt(level, { state: s, catalogue: pack.catalogue }),
            pack,
        });
    };
    const notShown = (prompt: string) =>
        (JSON.parse(section(prompt, 'LIVE_STATE')) as { notShown?: string }).notShown ?? '';

    it('SPOILERS-40: a counter gated on a mission is given once the mission is done', () => {
        expect(liveState(promptAt('left', { rescued: true })).counters).toEqual({
            Rupees: '5',
            'Zorblax wins': '0',
        });
        expect(liveState(promptAt('left', { rescued: false })).counters).toEqual({ Rupees: '5' });
    });

    it('SPOILERS-41: level 2 counts the counters it kept back, level 1 says nothing', () => {
        expect(notShown(promptAt('left', {}))).toMatch(
            /2 counters not shown: kept back by the player's spoiler setting/,
        );
        expect(notShown(promptAt('left', { rescued: true }))).toMatch(/1 counter not shown: kept/);
        expect(notShown(promptAt('found', {}))).not.toMatch(/counter/);
        expect(notShown(promptAt('all', {}))).not.toMatch(/counter/);
    });

    it('SPOILERS-41: a counter the state carries no value for is not counted as kept back', () => {
        const withGhost = packData({
            counters: [
                { id: 'wins', label: 'Zorblax wins', revealWhen: { flag: 'never' } },
                { id: 'ghost', label: 'Zorblax ghosts', revealWhen: { flag: 'never' } },
            ],
        });
        const s: GameState = { ...state, counters: { wins: 0 } };
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state: s,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt('left', { state: s, catalogue: withGhost.catalogue }),
            pack: withGhost,
        });
        expect(notShown(prompt)).toMatch(/1 counter not shown: kept/);
    });
});

/* SPOILERS-43: a counters row's reveal sees the catalogue's missions, so the prompt names what it lists. */
describe('SPOILERS-43: the prompt names a counter whose row is gated on a mission once it is done', () => {
    const pack = packData({
        counters: [{ id: 'wins', label: 'Zorblax wins' }],
        missions: [{ id: 'rescue', title: 'Rescue', group: 'main', done: { flag: 'rescued' } }],
        inventoryLayouts: [
            {
                kind: 'counters',
                id: 'secrets',
                title: 'Secrets',
                counters: ['wins'],
                revealWhen: { mission: 'rescue' },
            },
        ],
    });
    const prompt = (flags: Record<string, boolean>, withPack = true) => {
        const s: GameState = { ...state, flags, counters: { wins: 0 } };
        return buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state: s,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt('left', { state: s, catalogue: pack.catalogue }),
            ...(withPack ? { pack } : {}),
        });
    };

    it('names it once the mission is done, and leaves it out until then', () => {
        expect(liveState(prompt({ rescued: true })).counters).toEqual({ 'Zorblax wins': '0' });
        expect(liveState(prompt({ rescued: false })).counters).toEqual({});
        expect(prompt({ rescued: false })).not.toContain('Zorblax');
    });

    it('names nothing of it when the prompt has no pack', () => {
        expect(prompt({ rescued: true }, false)).not.toContain('Zorblax');
    });
});

describe('MAP-63: a pin of a still-a-place category stays in the AI list once the game ticks it', () => {
    const doors = packData({
        pinCategories: [
            {
                id: 'doors',
                label: 'Doors',
                shownByDefault: true,
                stillAPlace: true,
                doneWord: 'Opened',
            },
            { id: 'chests', label: 'Chests', shownByDefault: true },
        ],
    });
    const promptFor = (manual: string[] = []) => {
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: {
                ...manifest,
                locations: {
                    town: {
                        name: 'Town',
                        map: oneLayerMap([
                            pin('blue_door', {
                                category: 'doors',
                                collectedBy: { flag: 'opened' },
                            }),
                            pin('red_chest', {
                                category: 'chests',
                                collectedBy: { flag: 'opened' },
                            }),
                        ]),
                    },
                },
            },
            hintGraph: null,
            state: { ...state, flags: { opened: true } },
            recentEvents: [],
            maxTier: 2,
            pack: doors,
            manualDoneForGame: new Set(manual),
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        return prompt;
    };
    const listed = () =>
        JSON.parse(section(promptFor(), 'MAP_LANDMARKS')) as Array<{ id: string; state?: string }>;
    it('lists the opened door with its state, and drops the opened chest', () => {
        const pins = listed();
        expect(pins.find(p => p.id === 'blue_door')?.state).toBe('Opened');
        expect(pins.some(p => p.id === 'red_chest')).toBe(false);
    });
    it('drops a door the player ticked off by hand', () => {
        expect(promptFor(['town:blue_door']).includes('"blue_door"')).toBe(false);
    });
});

describe('SPOILERS-44: the tapped pin is the pin as the Map draws it', () => {
    const chest = pin('chest', {
        kind: 'objective',
        label: 'Truce Chest',
        collectedBy: { flag: 'shut' },
        context: 'Holds Tonic.',
        contextRevealWhen: { flag: 'opened' },
    });
    const focusedPin = (flags: Record<string, boolean>) => {
        const s = { ...state, locationId: 'town', flags };
        const m: GameManifest = {
            ...manifest,
            locations: { town: { name: 'Town', map: oneLayerMap([chest]) } },
        };
        /* a checklist row's Ask: the pin comes from the map as the pack wrote it */
        const target = collectiblePinOnMap(m.locations.town?.map, 'town', {
            id: 'c1',
            name: 'Truce Chest',
            locationId: 'town',
            collectedBy: { flag: 'shut' },
        });
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: m,
            hintGraph: null,
            state: s,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt('left', { state: s }),
            focusedLandmark: target?.lm ?? chest,
        });
        const data: { context?: string } = JSON.parse(section(prompt, 'FOCUSED_PIN'));
        return data;
    };

    it('leaves out a context whose reveal is unmet, and has it once met', () => {
        expect(focusedPin({})).not.toHaveProperty('context');
        expect(focusedPin({ opened: true }).context).toBe('Holds Tonic.');
    });
});

describe("SPOILERS-45: a pin's holds line reaches the prompt only when shown", () => {
    const chest = pin('chest', {
        kind: 'objective',
        label: 'Truce Chest',
        collectedBy: { flag: 'shut' },
        context: 'Read 600 / 1000 A.D. as the two eras.',
        holds: 'Holds Tonic.',
        holdsRevealWhen: { flag: 'opened' },
    });
    const promptAt = (flags: Record<string, boolean>) => {
        const s = { ...state, locationId: 'town', flags };
        const m: GameManifest = {
            ...manifest,
            locations: { town: { name: 'Town', map: oneLayerMap([chest]) } },
        };
        return buildSpoilerSafeSystemPrompt({
            manifest: m,
            hintGraph: null,
            state: s,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: scopeAt('left', { state: s }),
            focusedLandmark: chest,
        });
    };
    it('keeps it out of the pin list and the tapped pin while held back, the context stays', () => {
        const prompt = promptAt({});
        expect(prompt).not.toContain('Tonic');
        expect(prompt).toContain('600 / 1000 A.D.');
    });
    it('gives it to both once its reveal holds', () => {
        const prompt = promptAt({ opened: true });
        expect(section(prompt, 'FOCUSED_PIN')).toContain('Holds Tonic.');
        expect(prompt.split('Holds Tonic.').length - 1).toBeGreaterThanOrEqual(2);
    });
});

describe('ITEMS-95: an item card\'s "Dropped by" line is not in the prompt', () => {
    it("ITEMS-95: neither the pack sentence nor the enemy notes' drops reach the chat", () => {
        const pack = packToData({
            ...testPack,
            catalogue: {
                ...testPack.catalogue,
                items: [{ id: 'ring', label: 'Ring' }],
                reference: [
                    {
                        id: 'rings',
                        title: 'Rings',
                        entries: [
                            {
                                id: 'ring',
                                title: 'Ring',
                                item: 'ring',
                                droppedBy: 'zzDroppedBySentence',
                            },
                        ],
                    },
                ],
                actorNotes: { file: 'e.json', reference: { id: 'foes', title: 'Foes' } },
            },
        });
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state,
            recentEvents: [],
            maxTier: 2 as const,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
            pack,
        });
        expect(prompt).not.toContain('zzDroppedBySentence');
        expect(prompt.toLowerCase()).not.toContain('dropped by');
    });
});
