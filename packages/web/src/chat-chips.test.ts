import type { GameManifest, GameState, PackData } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { buildContextualChatPrompts } from './chat-chips.js';
import { oneLayerMap, pin, state as baseState } from './testing/fixtures.js';
import { categoryShownForCase, PIN_CATEGORY_CASES } from './testing/pinCategoryCases.js';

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
                        label: 'F1',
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
        });
        expect(chips.find(c => c.id === 'poi-plain')?.label).toBe('Chest');
        for (const c of chips) expect(c.label.trim()).not.toBe('');
    });
});

describe('objective chips', () => {
    const lampChips = (s: GameState) =>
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
});
