import type { GameManifest, GameState, MapLandmark, PackData, SpoilerLevel } from '@mabelguide/sdk';
import { scopeAt } from '../testing/spoilers.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { describe, expect, it } from 'vitest';
import { buildContextualChatPrompts } from './chat-chips.js';
import { isPinVisible } from '../map/pinVisibility.js';
import { buildSpoilerSafeSystemPrompt } from '../prompt/system-prompt.js';
import { mapOptionsFromSaved } from '../settings/prefs.js';
import { pinAsShown, pinSpoilerView } from '../spoilers/pinSpoilers.js';
import { cellMap, oneLayerMap, pin, state as baseState } from '../testing/fixtures.js';
import { categoryShownForCase, PIN_CATEGORY_CASES } from '../testing/pinCategoryCases.js';

/* A pack with a magic meter and small keys declared by role; ids are deliberately not Zelda's. */
const pack: PackData = {
    id: 'test',
    title: 'Test',
    world: { unitsPerMeter: 1 },
    catalogue: {
        items: [],
        counters: [
            { id: 'mana', label: 'Mana', role: 'magic', max: 100, format: 'percent' },
            { id: 'keys', label: 'Keys', role: 'keys' },
        ],
        flagSets: [],
        inventoryLayouts: [],
        missions: [],
        collectibles: [],
        reference: [],
        chips: [],
        pinRules: [],
    },
};

const manifest = (locationId: string, name: string): GameManifest => ({
    schemaVersion: 1,
    gameId: 'test',
    requiresStateSchema: 2,
    title: 'Test',
    capabilities: [],
    items: {},
    locations: {
        [locationId]: {
            name,
            /* only the pin list matters to chips; the rest of a map config is drawing detail */
            map: {
                layers: [
                    {
                        id: 'f1',
                        name: 'F1',
                        landmarks: [
                            {
                                id: 'key_chest',
                                label: 'Small Key Chest',
                                kind: 'objective',
                                world: [0, 0, 0],
                            },
                        ],
                    },
                ],
            } as unknown as GameManifest['locations'][string]['map'],
        },
    },
});

const state = (locationId: string, counters: Record<string, number>): GameState => ({
    phase: 'in_stage',
    provenance: { source: 'ram', asOf: 0 },
    locationId,
    position: null,
    inventory: [],
    objectives: {},
    flags: {},
    counters,
});

const chipIds = (locationId: string, name: string, counters: Record<string, number>) =>
    buildContextualChatPrompts({
        pack,
        manifest: manifest(locationId, name),
        state: state(locationId, counters),
        chatCount: 0,
        currentTier: 1,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
    }).map(c => c.id);

describe('chips from counters declared by role', () => {
    it('offers a magic refill in a boss fight when the magic-role counter is low', () => {
        expect(chipIds('t_boss', 'Boss', { mana: 20 })).toContain('boss-low-magic');
        expect(chipIds('t_boss', 'Boss', { mana: 80 })).not.toContain('boss-low-magic');
    });

    /* Unknown is not empty: no magic counter (no meter yet) never reads as "magic is low". */
    it('offers no magic refill when the magic counter is absent', () => {
        expect(chipIds('t_boss', 'Boss', {})).not.toContain('boss-low-magic');
    });

    it('asks where a Small Key is only when the keys-role counter is known to be 0', () => {
        expect(chipIds('t_dungeon', 'Dungeon', { keys: 0 })).toContain('dungeon-small-key');
        expect(chipIds('t_dungeon', 'Dungeon', { keys: 1 })).not.toContain('dungeon-small-key');
        expect(chipIds('t_dungeon', 'Dungeon', {})).not.toContain('dungeon-small-key');
    });
});

describe('chips name the place by the levels of the floor the player is on', () => {
    it('MAP-39: a chip says "Termina › Woodfall › Gallows", not the place alone', () => {
        const [floor] = oneLayerMap([]).layers;
        if (!floor) throw new Error('no floor');
        const levelled: GameManifest = {
            ...manifest('t_boss', 'Boss'),
            locations: {
                t_boss: {
                    name: 'Boss',
                    levels: ['Termina', 'Woodfall'],
                    map: {
                        viewBox: [100, 100],
                        hysteresisMs: 0,
                        layers: [
                            {
                                ...floor,
                                yRange: [-5, 5],
                                levels: ['Termina', 'Woodfall', 'Gallows'],
                            },
                        ],
                    },
                },
            },
        };
        const chips = buildContextualChatPrompts({
            pack,
            manifest: levelled,
            state: { ...state('t_boss', {}), position: { x: 0, y: 0, z: 0, headingDeg: 0 } },
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        expect(chips.some(c => c.prompt.includes('Termina › Woodfall › Gallows'))).toBe(true);
    });
});

describe('chips skip pins from a category the player does not show', () => {
    it.each(PIN_CATEGORY_CASES)('$name: offered $offered', c => {
        const target = pin('target', { kind: 'objective', ...c.category });
        const ids = buildContextualChatPrompts({
            pack,
            manifest: {
                ...manifest('temple', 'Temple'),
                locations: { temple: { name: 'Temple', map: oneLayerMap([target]) } },
            },
            state: baseState(),
            chatCount: 0,
            currentTier: 1,
            categoryShown: categoryShownForCase(c),
            spoilers: EVERYTHING_SCOPE,
        }).map(chip => chip.id);
        expect(ids.includes('chest-target')).toBe(c.offered);
    });
});

describe('chips read a kind-less pin as the map draws it', () => {
    /* Regression: a kind-less pin was never a poi here, though the map draws a plain one as poi */
    it('offers a plain kind-less chest as a named chest, not one waiting on an objective', () => {
        const ids = buildContextualChatPrompts({
            pack,
            manifest: {
                ...manifest('temple', 'Temple'),
                locations: {
                    temple: {
                        name: 'Temple',
                        map: oneLayerMap([
                            pin('side_chest', { label: 'Side Chest' }),
                            pin('boss_chest', { label: 'Boss Chest', requiresObjective: 'boss' }),
                        ]),
                    },
                },
            },
            state: baseState(),
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        }).map(chip => chip.id);
        expect(ids).toContain('poi-side_chest');
        expect(ids).not.toContain('poi-boss_chest');
    });
});

describe('chip words', () => {
    /* Regression: "Chest" with the word "Chest" taken out left a chip with no words */
    it('CHAT-01: keeps a pin named only "Chest" by its name', () => {
        const chips = buildContextualChatPrompts({
            pack,
            manifest: {
                ...manifest('temple', 'Temple'),
                locations: {
                    temple: {
                        name: 'Temple',
                        map: oneLayerMap([pin('plain', { label: 'Chest' })]),
                    },
                },
            },
            state: baseState(),
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        expect(chips.find(c => c.id === 'poi-plain')?.label).toBe('Chest');
        for (const c of chips) expect(c.label.trim()).not.toBe('');
    });
});

describe('objective chips', () => {
    const lampChips = (s: GameState, spoilers = EVERYTHING_SCOPE) =>
        buildContextualChatPrompts({
            pack,
            manifest: {
                ...manifest('cave', 'Cave'),
                locations: {
                    cave: {
                        name: 'Cave',
                        objectives: [
                            { id: 'light', label: 'Light it', completedByItems: ['lamp'] },
                        ],
                    },
                },
            },
            state: s,
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers,
        }).map(c => c.id);

    it('asks how to finish an objective only when it is known to be open', () => {
        expect(lampChips(baseState({ locationId: 'cave', inventory: [] }))).toContain(
            'obj-inc-light',
        );
        expect(lampChips(baseState({ locationId: 'cave', inventory: ['lamp'] }))).not.toContain(
            'obj-inc-light',
        );
        /* an unread inventory can't say the lamp isn't held: the objective may be done */
        const { inventory: _read, ...unread } = baseState({ locationId: 'cave' });
        expect(lampChips(unread)).not.toContain('obj-inc-light');
    });

    it("MISSIONS-25: no chip asks how to finish an objective whose flags aren't streamed (an attract demo)", () => {
        const chipsFor = (flags: Record<string, boolean>) =>
            buildContextualChatPrompts({
                pack,
                manifest: {
                    ...manifest('e1m1', 'E1M1'),
                    locations: {
                        e1m1: {
                            name: 'E1M1',
                            objectives: [
                                {
                                    id: 'exit',
                                    label: 'Reach the exit',
                                    completedByFlags: ['e1m1.finished'],
                                },
                            ],
                        },
                    },
                },
                state: baseState({ locationId: 'e1m1', flags }),
                chatCount: 0,
                currentTier: 1,
                categoryShown: () => true,
                spoilers: EVERYTHING_SCOPE,
            }).map(c => c.id);
        expect(chipsFor({})).not.toContain('obj-inc-exit');
        expect(chipsFor({ 'e1m1.finished': false })).toContain('obj-inc-exit');
        expect(chipsFor({ 'e1m1.finished': true })).not.toContain('obj-inc-exit');
    });

    it('SPOILERS-16: level 1 asks about no objective not done, as its prompt names none', () => {
        const open = baseState({ locationId: 'cave', inventory: [] });
        expect(lampChips(open, scopeAt('left', { state: open }))).toContain('obj-inc-light');
        expect(lampChips(open, scopeAt('found', { state: open }))).not.toContain('obj-inc-light');
    });
});

describe('SPOILERS-16: chips at each level', () => {
    const withPack: PackData = {
        ...pack,
        catalogue: {
            ...pack.catalogue,
            items: [{ id: 'bow', label: 'Fairy Bow' }],
            chips: [
                { id: 'bow-tips', label: 'Fairy Bow tips', prompt: 'How do I aim?' },
                { id: 'aim', label: 'Aiming', prompt: 'How do I aim the Fairy Bow?' },
            ],
        },
    };
    const chips = (level: SpoilerLevel, reveals: string[] = []) => {
        const s = baseState();
        const m: GameManifest = {
            ...manifest('temple', 'Temple'),
            locations: {
                temple: {
                    name: 'Temple',
                    map: oneLayerMap([
                        pin('secret', { label: 'Hidden Chest', revealWhen: { flag: 'seen' } }),
                    ]),
                },
            },
        };
        return buildContextualChatPrompts({
            pack: withPack,
            manifest: m,
            state: s,
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: scopeAt(level, {
                catalogue: withPack.catalogue,
                state: s,
                manifest: m,
                reveals,
            }),
        })
            .map(c => c.id)
            .filter(id => ['poi-secret', 'bow-tips', 'aim'].includes(id));
    };

    it('level 3 offers every chip', () => {
        expect(chips('all')).toEqual(['poi-secret', 'bow-tips', 'aim']);
    });

    it.each(['left', 'found'] as const)(
        'level %s offers no chip whose words or question name something unseen, nor a pin it keeps back',
        level => {
            const ids = chips(level);
            expect(ids).toEqual([]);
        },
    );

    it('MAP-99: level 1 offers no chip for a pin in a cell not explored yet', () => {
        const s = baseState({ flags: { b: false } });
        const m: GameManifest = {
            ...manifest('temple', 'Temple'),
            locations: {
                temple: {
                    name: 'Temple',
                    map: cellMap([pin('secret', { label: 'Hidden Chest', cell: 'b' })], ['b']),
                },
            },
        };
        const ids = (flags: Record<string, boolean>) => {
            const st = { ...s, flags };
            return buildContextualChatPrompts({
                pack: withPack,
                manifest: m,
                state: st,
                chatCount: 0,
                currentTier: 1,
                categoryShown: () => true,
                spoilers: scopeAt('found', {
                    catalogue: withPack.catalogue,
                    state: st,
                    manifest: m,
                }),
            }).map(c => c.id);
        };
        expect(ids({ b: false })).not.toContain('poi-secret');
        expect(ids({ b: true })).toContain('poi-secret');
    });

    /* mabelguide-n64 d527f9b: a chip that may name what its revealWhen keeps back */
    it('SPOILERS-26: below level 3 a pack chip waits for its revealWhen', () => {
        const gated: PackData = {
            ...pack,
            catalogue: {
                ...pack.catalogue,
                chips: [
                    { id: 'g', label: 'Late tips', prompt: 'Tips?', revealWhen: { flag: 'late' } },
                ],
            },
        };
        const ids = (level: SpoilerLevel, flags: Record<string, boolean>) => {
            const s = baseState({ flags });
            return buildContextualChatPrompts({
                pack: gated,
                manifest: manifest('temple', 'Temple'),
                state: s,
                chatCount: 0,
                currentTier: 1,
                categoryShown: () => true,
                spoilers: scopeAt(level, { catalogue: gated.catalogue, state: s }),
            }).map(c => c.id);
        };
        expect(ids('left', {})).not.toContain('g');
        expect(ids('found', {})).not.toContain('g');
        expect(ids('all', {})).toContain('g');
        expect(ids('left', { late: true })).toContain('g');
    });

    it('SPOILERS-13: a revealed thing is asked about again', () => {
        expect(chips('left', ['item:bow', 'pin:temple/secret'])).toEqual([
            'poi-secret',
            'bow-tips',
            'aim',
        ]);
    });
});

describe('SPOILERS-44: a chip gives the prompt a pin as the Map shows it', () => {
    const shut = pin('chest', {
        kind: 'objective',
        label: 'Truce Chest',
        context: 'Holds Tonic.',
        contextRevealWhen: { flag: 'opened' },
    });
    const gone = pin('gone_chest', {
        kind: 'objective',
        label: 'Gone Chest',
        hiddenWhen: { flag: 'gone' },
    });
    const plain = pin('plain_chest', { kind: 'objective', label: 'Plain Chest', context: 'Near.' });

    const chipsFor = (flags: Record<string, boolean>, pins = [shut, gone, plain]) => {
        const s = baseState({ flags });
        return buildContextualChatPrompts({
            pack,
            manifest: {
                ...manifest('temple', 'Temple'),
                locations: { temple: { name: 'Temple', map: oneLayerMap(pins) } },
            },
            state: s,
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: scopeAt('left', { state: s }),
        });
    };
    const landmarkOf = (flags: Record<string, boolean>, id: string) =>
        chipsFor(flags).find(c => c.id === `chest-${id}`)?.landmark;

    it('(a) hands the prompt no context while its reveal is unmet, and the context once met', () => {
        const held = landmarkOf({}, 'chest');
        expect(held).toBeDefined();
        expect(held).not.toHaveProperty('context');
        const prompt = (lm: MapLandmark | undefined) =>
            buildSpoilerSafeSystemPrompt({
                manifest: manifest('temple', 'Temple'),
                hintGraph: null,
                state: baseState(),
                recentEvents: [],
                maxTier: 2,
                categoryShown: () => true,
                spoilers: EVERYTHING_SCOPE,
                focusedLandmark: lm,
            });
        expect(prompt(held)).not.toContain('Holds Tonic.');
        const open = landmarkOf({ opened: true }, 'chest');
        expect(open?.context).toBe('Holds Tonic.');
        expect(prompt(open)).toContain('Holds Tonic.');
    });

    it('(b) offers no chip for a pin its pack hides with hiddenWhen', () => {
        const ids = (flags: Record<string, boolean>) => chipsFor(flags).map(c => c.id);
        expect(ids({})).toContain('chest-gone_chest');
        expect(ids({ gone: true })).not.toContain('chest-gone_chest');
    });

    it('lists the same pins the Map lists, as the Map shows them, for a mixed set', () => {
        const s = baseState({ flags: { gone: true } });
        const sc = {
            scope: scopeAt('left', { state: s }),
            state: s,
            pinRules: [],
            manualDoneForGame: undefined,
            pinCategories: [],
        };
        const mapList = [shut, gone, plain]
            .filter(
                lm =>
                    isPinVisible(lm, {
                        gameState: s,
                        manualDoneForGame: undefined,
                        pinRules: [],
                        mapOptions: mapOptionsFromSaved({}),
                        liveNpcCoveredRooms: new Set(),
                        liveCoveredRooms: new Set(),
                        activeObjectiveIds: new Set(),
                        difficultyUnknown: false,
                        isSpotlighted: () => false,
                        categoryShown: () => true,
                        pinCategories: [],
                    }) && pinSpoilerView(lm, 'temple', sc) === 'shown',
            )
            .map(lm => pinAsShown(lm, 'temple', sc));
        const chipList = chipsFor({ gone: true }).flatMap(c => (c.landmark ? [c.landmark] : []));
        expect(chipList).toEqual(mapList);
        expect(mapList.map(lm => lm.id)).toEqual(['chest', 'plain_chest']);
    });
});

describe('chip words by width', () => {
    const LONG = 'Kokiri Forest Training Grounds and the Lost Woods Gate';
    const build = (m: GameManifest, s: GameState) =>
        buildContextualChatPrompts({
            pack,
            manifest: m,
            state: s,
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });

    it('CHAT-11: the general chips do not repeat the place, but their questions name it', () => {
        const chips = build(manifest('temple', LONG), state('temple', {}));
        const next = chips.find(c => c.id === 'next-step-temple');
        const secrets = chips.find(c => c.id === 'room-overlooked-temple');
        expect(next?.label).toBe('Next step here');
        expect(secrets?.label).toBe('Secrets here');
        expect(next?.prompt).toContain(LONG);
        expect(secrets?.prompt).toContain(LONG);
    });

    it('CHAT-12: a label holds the whole text, never cut to a count of letters', () => {
        const chips = build(
            {
                ...manifest('temple', 'Temple'),
                locations: {
                    temple: {
                        name: 'Temple',
                        map: oneLayerMap([pin('long', { label: `${LONG} Side Chest` })]),
                    },
                },
            },
            baseState(),
        );
        expect(chips.find(c => c.id === 'poi-long')?.label).toBe(`${LONG} Side`);
        for (const c of chips) expect(c.label).not.toContain('…');
    });
});

describe('what is left to collect here', () => {
    const pins = ['Missiles', 'Tank', 'Coin'].map((label, i) => pin(`p${i}`, { label }));
    const set = (id: string, noun: string, title: string) => ({ id, noun, title });
    const chips = (own: PackData['catalogue']['chips']) =>
        buildContextualChatPrompts({
            pack: {
                ...pack,
                catalogue: {
                    ...pack.catalogue,
                    chips: own,
                    collectibles: [
                        set(
                            'missiles',
                            'Missiles',
                            'Missiles. Hidden ones aren’t counted until found',
                        ),
                        set('tanks', 'Tank', 'Tanks of the west (12)'),
                        set('more-tanks', 'Tank', 'Tanks of the east'),
                        set('coins', 'Coin', 'Coins'),
                        set('keys', 'Key', 'Keys'),
                    ],
                },
            },
            manifest: {
                ...manifest('temple', 'Temple'),
                locations: { temple: { name: 'Temple', map: oneLayerMap(pins) } },
            },
            state: baseState(),
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });

    it('CHAT-38: is asked by the noun, never the heading, and once for two lists of one thing', () => {
        const [first, ...rest] = chips([]);
        expect(first?.label).toBe('Any Missiles left here?');
        expect(first?.prompt).toMatch(/^Any Missiles left in [^.?]+\? Where, and can I get there/);
        expect(rest.map(c => c.label).slice(0, 2)).toEqual([
            'Any Tank left here?',
            'Any Coin left here?',
        ]);
    });

    it('CHAT-39: comes after the questions the pack wrote for the moment', () => {
        const own = ['one', 'two'].map(id => ({ id, label: `Ask ${id}`, prompt: `Ask ${id}` }));
        expect(chips(own).map(c => c.label)).toEqual([
            'Ask one',
            'Ask two',
            'Any Missiles left here?',
            'Any Tank left here?',
        ]);
    });
});
