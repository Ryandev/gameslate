import type { GameManifest, GameState, HintGraph, PackData, SessionEvent } from '@mabelguide/sdk';
import { EVERYTHING_SCOPE } from './spoilers/spoiler-scope.js';
import { describe, expect, it } from 'vitest';
import { buildContextualChatPrompts } from './ai/chat-chips.js';
import { UNLISTED_AREA } from './prompt/prompt-names.js';
import { knownFlagIds, PROMPT_ACTORS_MAX, PROMPT_STATE_MAX_CHARS } from './prompt/prompt-state.js';
import { spotQuestion } from './map/spotHint.js';
import { buildSpoilerSafeSystemPrompt } from './prompt/system-prompt.js';
import { hint, oneLayerMap, packData, state as makeState } from './testing/fixtures.js';
import { block, many, MAX_KEYS, secret, section, type LiveState } from './testing/promptState.js';

/* CHAT-08, field by field: each field the plugin controls is named by installed data or left out
 * and counted in the core's words. */

const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    difficulties: { hard: { label: 'Hard', rank: 2 } },
    locations: {
        temple: { name: 'Temple', objectives: [{ id: 'boss', label: 'Beat the boss' }] },
    },
    items: { lamp: { name: 'Oil Lamp', category: 'tool' } },
};
const pack: PackData = packData({
    missions: [{ id: 'm', title: 'M', group: 'main', done: { flag: 'is_adult' } }],
});
const live = (prompt: string) => JSON.parse(block(prompt)) as LiveState;

interface Over {
    manifest?: GameManifest;
    pack?: PackData | undefined;
    recentEvents?: SessionEvent[];
    hintGraph?: HintGraph | null;
}
function promptFor(state: GameState, over: Over = {}) {
    return buildSpoilerSafeSystemPrompt({
        manifest,
        hintGraph: null,
        state,
        recentEvents: [],
        maxTier: 2,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
        pack,
        ...over,
    });
}

describe('CHAT-08: the area and the difficulty', () => {
    const unlisted = makeState({ locationId: secret(1), difficulty: secret(2) });

    it('CHAT-08: an area or difficulty the registry does not list goes by core words, counted', () => {
        const prompt = promptFor(unlisted);
        expect(prompt).not.toContain('leak');
        const state = live(prompt);
        expect(state.location).toBe(UNLISTED_AREA);
        expect(state.timeOrDifficulty).toBeUndefined();
        expect(state.notShown).toBe(
            "1 area name and 1 difficulty name not shown: not in the pack's catalogue.",
        );
    });

    it('CHAT-08: listed ones go by the registry names', () => {
        const state = live(promptFor(makeState({ difficulty: 'hard' })));
        expect(state.location).toBe('Temple');
        expect(state.timeOrDifficulty).toBe('Hard');
    });

    it('CHAT-08: the suggested questions name them the same way', () => {
        const chips = buildContextualChatPrompts({
            pack,
            manifest,
            state: unlisted,
            chatCount: 0,
            currentTier: 1,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
        });
        expect(chips.length).toBeGreaterThan(0);
        expect(JSON.stringify(chips.map(c => [c.label, c.prompt]))).not.toContain('leak');
    });
});

describe('CHAT-08: equipped', () => {
    it.each([
        ['not tracked when the pack leaves it out', undefined, 'not tracked'],
        ['None when nothing is equipped', null, 'None'],
        ['by name when the pack names it', 'lamp', 'Oil Lamp'],
        ['in core words when it does not', secret(0), "an item the pack doesn't name"],
    ])('CHAT-08: %s', (_name, equipped, shown) => {
        const prompt = promptFor(makeState(equipped === undefined ? {} : { equipped }));
        expect(live(prompt).equipped).toBe(shown);
        expect(prompt).not.toContain('leak');
    });
});

describe('CHAT-08: inventory', () => {
    it('CHAT-08: an inventory with nothing named reads as a core sentence, not an empty list', () => {
        const state = live(promptFor(makeState({ inventory: [secret(0), secret(1)] })));
        expect(state.inventory).toBe('2 items held, none named by the pack');
    });

    it('CHAT-08: with no pack loaded, the reason says so', () => {
        const state = live(
            promptFor(makeState({ flags: { [secret(0)]: true } }), { pack: undefined }),
        );
        expect(state.notShown).toBe('1 flag not shown: no game pack loaded.');
    });
});

describe('CHAT-08: live actors', () => {
    const withMap: GameManifest = {
        ...manifest,
        locations: { temple: { name: 'Temple', map: oneLayerMap([]) } },
    };
    const actor = (id: string, label: string) => ({ id, label, x: 0, y: 0, z: 0 });

    it('CHAT-08: an enemy label, an NPC label or an NPC id over 48 characters stays out, counted', () => {
        const prompt = promptFor(
            makeState({
                enemies: [actor('e1', secret(1)), actor('e2', 'Guard')],
                npcs: [actor('n1', secret(2)), actor(secret(3), 'Smith'), actor('n3', 'Baker')],
            }),
            { manifest: withMap },
        );
        expect(prompt).not.toContain('leak');
        expect(live(prompt).activeEnemiesInArea).toEqual(['Guard']);
        expect(prompt).toContain('"label":"Baker"');
        expect(live(prompt).notShown).toBe(
            "1 enemy name and 2 characters not shown: over the prompt's size limit.",
        );
    });
});

describe('CHAT-08: recent events', () => {
    const event = (kind: SessionEvent['kind'], key: string): SessionEvent => ({
        id: key,
        timestamp: 0,
        gameId: 'game',
        kind,
        key,
    });

    it.each([
        ['item_gained', 'lamp', 'item_gained:Oil Lamp'],
        ['stage_entered', 'temple', 'stage_entered:Temple'],
        ['flag_triggered', 'is_adult', 'flag_triggered:is_adult'],
        ['objective_completed', 'boss', 'objective_completed:boss'],
        ['objective_failed', 'boss', 'objective_failed:boss'],
    ] as const)('CHAT-08: %s names a known key, drops an unknown one', (kind, key, line) => {
        const state = live(
            promptFor(makeState(), { recentEvents: [event(kind, key), event(kind, secret(0))] }),
        );
        expect(state.recentEvents).toEqual([line]);
        expect(state.notShown).toBe("1 recent event not shown: not in the pack's catalogue.");
    });
});

describe('CHAT-08: knownFlagIds', () => {
    it("reads the catalogue's conditions, registry objectives and hints, ages included", () => {
        const registry: GameManifest = {
            ...manifest,
            locations: {
                temple: {
                    name: 'Temple',
                    objectives: [
                        { id: 'o', label: 'O', completedByFlags: ['door_open'] },
                        {
                            id: 'p',
                            label: 'P',
                            completedBy: { all: [{ flag: 'lever' }, { not: { flag: 'trap' } }] },
                        },
                    ],
                },
            },
        };
        const hints: HintGraph = {
            schemaVersion: 1,
            gameId: 'game',
            hints: [
                {
                    ...hint('h', 'Look'),
                    requires: { flags: ['bridge_down'], age: 'child' },
                    excludes: { flags: ['boss_dead'] },
                },
            ],
        };
        expect([...knownFlagIds(pack.catalogue, registry, hints)].sort()).toEqual([
            'age_child',
            'boss_dead',
            'bridge_down',
            'door_open',
            'is_adult',
            'is_child',
            'lever',
            'trap',
        ]);
    });
});

describe('CHAT-36: knownFlagIds and a hint when', () => {
    it("counts the flags a hint's when reads, whatever it nests them in", () => {
        const hints: HintGraph = {
            schemaVersion: 1,
            gameId: 'game',
            hints: [
                {
                    ...hint('h', 'Look'),
                    locationIds: [],
                    requires: {
                        when: {
                            all: [{ flag: 'story_3' }, { not: { any: [{ flag: 'story_9' }] } }],
                        },
                    },
                },
            ],
        };
        const known = knownFlagIds(undefined, manifest, hints);
        expect([...known].sort()).toEqual(['story_3', 'story_9']);
    });
});

describe('CHAT-08: the cap covers every list', () => {
    const named = (n: number) => ({
        items: many(n, i => ({ id: `item${i}`, label: `Item ${i}` })),
        counters: many(n, i => ({ id: `c${i}`, label: `Counter ${i}` })),
    });

    it('CHAT-08: stage objectives and counters past the cap are counted, the block stays under it', () => {
        const big: GameManifest = {
            ...manifest,
            locations: {
                temple: {
                    name: 'Temple',
                    objectives: many(MAX_KEYS, i => ({ id: `o${i}`, label: `Objective ${i}` })),
                },
            },
        };
        const prompt = promptFor(
            makeState({ counters: Object.fromEntries(many(MAX_KEYS, i => [`c${i}`, i])) }),
            { manifest: big, pack: packData({ counters: named(MAX_KEYS).counters }) },
        );
        expect(block(prompt).length).toBeLessThanOrEqual(PROMPT_STATE_MAX_CHARS);
        expect(live(prompt).notShown).toMatch(
            /^\d{4} objectives and \d{4} counters not shown: over the prompt's size limit\.$/,
        );
    });

    it('CHAT-08: objectives and enemy names cut by the cap are counted', () => {
        const objectives = many(50, i => ({ id: `o${i}`, label: `O${i}` }));
        const registry: GameManifest = {
            ...manifest,
            locations: { temple: { name: 'Temple' }, far: { name: 'Far', objectives } },
        };
        const prompt = promptFor(
            makeState({
                inventory: many(MAX_KEYS, i => `item${i}`),
                objectives: Object.fromEntries(objectives.map(o => [o.id, 'complete' as const])),
                enemies: many(3, i => ({ id: `e${i}`, label: `Enemy ${i}`, x: 0, y: 0, z: 0 })),
            }),
            { manifest: registry, pack: packData({ items: named(MAX_KEYS).items }) },
        );
        expect(live(prompt).notShown).toMatch(
            /^\d+ items, 50 objectives and 3 enemy names not shown: over the prompt's size limit\.$/,
        );
        expect(PROMPT_ACTORS_MAX).toBeGreaterThan(3);
    });

    it('CHAT-08: a fixed part that cannot fit is a programming error, said loud', () => {
        const huge: GameManifest = {
            ...manifest,
            difficulties: { hard: { label: 'T'.repeat(PROMPT_STATE_MAX_CHARS), rank: 1 } },
        };
        const s = makeState({ difficulty: 'hard' });
        expect(() => promptFor(s, { manifest: huge })).toThrow(/before any list/);
    });
});

describe('CHAT-08: Ask AI on a tapped live actor', () => {
    const tapped = (kind: 'enemy' | 'npc', id: string, label: string) => ({
        id,
        label,
        kind,
        world: [1, 2, 3] as [number, number, number],
    });
    const ask = (focusedLandmark: ReturnType<typeof tapped>) =>
        buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state: makeState(),
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
            allowMapTrail: true,
            focusedLandmark,
        });
    const question = (lm: ReturnType<typeof tapped>) =>
        spotQuestion({
            title: lm.label,
            lm,
            customPin: undefined,
            locationTitle: 'Temple',
            note: null,
        });

    it('CHAT-08: an over-long id or label goes by core words, with no route tag', () => {
        const enemy = tapped('enemy', secret(0), secret(1));
        const npc = tapped('npc', 'n1', secret(2));
        expect(ask(enemy)).not.toContain('leak');
        expect(ask(enemy)).not.toContain('[[TRAIL:');
        expect(JSON.parse(section(ask(enemy), 'FOCUSED_PIN'))).toEqual({
            label: 'this enemy',
            coords: [1, 2, 3],
        });
        expect(ask(npc)).not.toContain('leak');
        expect(question(enemy)).toBe(
            'How do I defeat this enemy in Temple using my current inventory?',
        );
        expect(question(npc)).toContain('What is this character');
        expect(question(npc)).not.toContain('leak');
    });

    it('CHAT-08: a short one keeps its name and route', () => {
        const guard = tapped('enemy', 'e7', 'Guard');
        expect(JSON.parse(section(ask(guard), 'FOCUSED_PIN'))).toMatchObject({
            id: 'e7',
            label: 'Guard',
        });
        expect(ask(guard)).toContain('[[TRAIL:<FOCUSED_PIN\'s "id">|Route to');
        expect(question(guard)).toContain('defeat Guard in Temple');
    });
});
