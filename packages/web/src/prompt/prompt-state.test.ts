import type { GameManifest, GameState, HintGraph, PackData } from '@mabelguide/sdk';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { describe, expect, it } from 'vitest';
import { omittedLine } from './prompt-omissions.js';
import {
    PROMPT_ACTORS_MAX,
    PROMPT_FACTS_MAX_CHARS,
    PROMPT_STATE_MAX_CHARS,
} from './prompt-state.js';
import { buildSpoilerSafeSystemPrompt } from './system-prompt.js';
import { hint, oneLayerMap, packData, state as makeState } from '../testing/fixtures.js';
import {
    block,
    many,
    MAX_ID_CHARS,
    MAX_KEYS,
    secret,
    type LiveState,
} from '../testing/promptState.js';

/*
 * CHAT-08 (security audit M4): the prompt's LIVE_STATE carries only what the installed pack data
 * names, by its names, with the pack's free text bounded and the whole block capped.
 */

const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    locations: { temple: { name: 'Temple' } },
    items: { lamp: { name: 'Oil Lamp', category: 'tool' } },
};
const pack: PackData = packData({
    items: [{ id: 'sword', label: 'Short Sword' }],
    missions: [
        {
            id: 'grow-up',
            title: 'Grow up',
            group: 'main',
            done: { all: [{ flag: 'is_adult' }, { has: 'sword' }] },
        },
    ],
});
const hints: HintGraph = {
    schemaVersion: 1,
    gameId: 'game',
    hints: [{ ...hint('h1', 'Look up'), requires: { flags: ['bridge_down'] } }],
};

const live = (prompt: string) => JSON.parse(block(prompt)) as LiveState;

function promptFor(state: GameState, over: { pack?: PackData; progressFacts?: string[] } = {}) {
    return buildSpoilerSafeSystemPrompt({
        manifest,
        hintGraph: hints,
        state,
        recentEvents: [],
        maxTier: 2,
        categoryShown: () => true,
        spoilers: EVERYTHING_SCOPE,
        pack,
        ...over,
    });
}

describe('CHAT-08: the prompt carries only what the pack names, capped', () => {
    it('CHAT-08: 4,000 uncatalogued flags stay off the prompt, counted in the core’s words', () => {
        const flags = Object.fromEntries(many(MAX_KEYS, i => [secret(i), true]));
        const prompt = promptFor(makeState({ flags }));
        expect(block(prompt).length).toBeLessThanOrEqual(PROMPT_STATE_MAX_CHARS);
        expect(live(prompt).notShown).toBe("4000 flags not shown: not in the pack's catalogue.");
        expect(prompt).not.toContain('leak');
    });

    it('CHAT-08: uncatalogued items, equipment, objectives and events stay off the prompt', () => {
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest,
            hintGraph: null,
            state: makeState({
                inventory: many(MAX_KEYS, secret),
                equipped: secret(-1),
                objectives: Object.fromEntries(many(10, i => [secret(i), 'complete' as const])),
            }),
            recentEvents: many(3, i => ({
                id: `e${i}`,
                timestamp: 0,
                gameId: 'game',
                kind: 'item_gained' as const,
                key: secret(i),
            })),
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
            pack,
        });
        expect(prompt).not.toContain('leak');
        expect(live(prompt).notShown).toBe(
            "4001 items, 10 objectives and 3 recent events not shown: not in the pack's catalogue.",
        );
    });

    it('COOP-04: partners, where they are and their numbers stay off the prompt', () => {
        const prompt = promptFor(
            makeState({
                locationId: 'temple',
                partners: [
                    { player: 2, locationId: 'temple', position: { x: 4321, y: 5, z: 6789 } },
                    { player: 3, locationId: 'leakplace' },
                ],
            }),
        );
        expect(prompt).toContain('LIVE_STATE');
        expect(prompt).not.toMatch(/partner|P2|Player 2|4321|6789|leakplace/i);
    });

    it('CHAT-08: flags the pack reads and items it names appear, items by their names', () => {
        const s = makeState({
            flags: { is_adult: true, bridge_down: false, [secret(0)]: true },
            inventory: ['sword', 'lamp'],
            equipped: 'sword',
        });
        const state = live(promptFor(s));
        expect(state.flags).toEqual({ is_adult: true, bridge_down: false });
        expect(state.inventory).toEqual(['Short Sword', 'Oil Lamp']);
        expect(state.equipped).toBe('Short Sword');
        expect(state.notShown).toBe("1 flag not shown: not in the pack's catalogue.");
    });

    it("ITEMS-25: items the pack doesn't read are named apart, never as not held", () => {
        const s = makeState({ inventory: ['sword'], inventoryUnread: ['lamp', secret(0)] });
        const state = live(promptFor(s));
        expect(state.inventory).toEqual(['Short Sword']);
        expect(state.inventoryNotRead).toEqual(['Oil Lamp']);
        expect(state.notShown).toBe("1 item not shown: not in the pack's catalogue.");
        const none = live(promptFor(makeState({ inventory: ['sword'] })));
        expect(none).not.toHaveProperty('inventoryNotRead');
        const { inventory: _read, ...unread } = makeState({ inventoryUnread: ['lamp'] });
        expect(live(promptFor(unread))).not.toHaveProperty('inventoryNotRead');
    });

    it('MAP-39: the AI is told where the player is by the whole list of levels', () => {
        const base = oneLayerMap([]);
        const [floor] = base.layers;
        if (!floor) throw new Error('no floor');
        const levelled: GameManifest = {
            ...manifest,
            locations: {
                temple: {
                    name: 'Temple',
                    levels: ['Termina', 'Woodfall'],
                    map: {
                        ...base,
                        layers: [
                            {
                                ...floor,
                                yRange: [-5, 5],
                                levels: ['Termina', 'Woodfall', 'Temple'],
                            },
                        ],
                    },
                },
            },
        };
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: levelled,
            hintGraph: hints,
            state: makeState({}),
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
            pack,
        });
        expect(live(prompt).location).toBe('Termina › Woodfall › Temple');
    });

    it('CHAT-08: the cap holds over a huge catalogued set, the rest counted', () => {
        const ids = many(MAX_KEYS, i => `item${i}`);
        const huge = packData({
            items: ids.map(id => ({ id, label: secret(0) })),
            missions: many(MAX_KEYS, i => ({
                id: `m${i}`,
                title: 'M',
                group: 'main' as const,
                done: { flag: `f${i}`.padEnd(MAX_ID_CHARS, 'f') },
            })),
        });
        const flags = Object.fromEntries(
            many(MAX_KEYS, i => [`f${i}`.padEnd(MAX_ID_CHARS, 'f'), true]),
        );
        const prompt = promptFor(makeState({ inventory: ids, flags }), { pack: huge });
        expect(block(prompt).length).toBeLessThanOrEqual(PROMPT_STATE_MAX_CHARS);
        expect(live(prompt).notShown).toMatch(
            /^4000 flags and \d+ items not shown: over the prompt's size limit\.$/,
        );
    });

    it('CHAT-08: the cap holds to the character, with facts and enemies beside the lists', () => {
        const ids = many(MAX_KEYS, i => `item${i}`);
        /* CHAT-09: the last labels are escaped in the block (`<` is 6 characters), so the cap is
         * on the escaped text */
        for (const label of [1, 7, 13, 40].map(n => 'n'.repeat(n)).concat('<&>'.repeat(5))) {
            const named = packData({ items: ids.map(id => ({ id, label })) });
            const s = makeState({
                inventory: ids,
                enemies: many(3, i => ({ id: `e${i}`, label: `Enemy ${i}`, x: 0, y: 0, z: 0 })),
            });
            const length = block(promptFor(s, { pack: named, progressFacts: ['A fact.'] })).length;
            expect(length).toBeLessThanOrEqual(PROMPT_STATE_MAX_CHARS);
            /* and it fills: what's left is less than the omission line it held back */
            expect(length).toBeGreaterThan(PROMPT_STATE_MAX_CHARS - 400);
        }
    });

    it('CHAT-08: the pack’s facts and live actors are bounded', () => {
        const facts = many(200, i => `${i} `.padEnd(1000, 'x'));
        const s = makeState({
            enemies: many(MAX_KEYS, i => ({ id: `e${i}`, label: `Enemy ${i}`, x: 0, y: 0, z: 0 })),
            npcs: many(MAX_KEYS, i => ({ id: `n${i}`, label: `Person ${i}`, x: 0, y: 0, z: 0 })),
        });
        const withMap: GameManifest = {
            ...manifest,
            locations: { temple: { name: 'Temple', map: oneLayerMap([]) } },
        };
        const prompt = buildSpoilerSafeSystemPrompt({
            manifest: withMap,
            hintGraph: null,
            state: s,
            recentEvents: [],
            maxTier: 2,
            categoryShown: () => true,
            spoilers: EVERYTHING_SCOPE,
            pack,
            progressFacts: facts,
        });
        const state = live(prompt);
        expect(JSON.stringify(state.progressFacts).length).toBeLessThanOrEqual(
            PROMPT_FACTS_MAX_CHARS,
        );
        expect(state.activeEnemiesInArea).toHaveLength(PROMPT_ACTORS_MAX);
        expect(prompt.match(/"kind":"npc"/g)).toHaveLength(PROMPT_ACTORS_MAX);
        const factsLeft = facts.length - (state.progressFacts?.length ?? 0);
        expect(factsLeft).toBeGreaterThan(0);
        expect(state.notShown).toBe(
            `${factsLeft} facts, ${MAX_KEYS - PROMPT_ACTORS_MAX} enemy names and ${MAX_KEYS - PROMPT_ACTORS_MAX} characters not shown: over the prompt's size limit.`,
        );
    });

    it('CHAT-08: a real-sized state fits whole: the largest pinned inventory (354 items) by name, 6 facts', () => {
        /* the largest real inventory (paper-mario-64, 354 items, names averaging 12 characters,
         * the longest 26), 6 facts at the longest real view text, 20 counters */
        const ids = many(354, i => `item_${i}`);
        const real = packData({
            items: ids.map((id, i) => ({
                id,
                label: i === 0 ? 'Ultra Hammer Upgrade Badge' : 'Fire Flower!',
            })),
            counters: many(20, i => ({ id: `c${i}`, label: `Counter ${i}` })),
        });
        const prompt = promptFor(
            makeState({
                inventory: ids,
                counters: Object.fromEntries(many(20, i => [`c${i}`, 999])),
            }),
            { pack: real, progressFacts: many(6, () => 'f'.repeat(201)) },
        );
        expect(live(prompt).notShown).toBeUndefined();
        expect(block(prompt).length).toBeLessThan(PROMPT_STATE_MAX_CHARS);
    });
});

describe('omittedLine', () => {
    it('says nothing when nothing is left out', () => {
        expect(omittedLine({}, { flags: 0 }, true)).toBeUndefined();
    });

    it('names both reasons, singular and plural', () => {
        expect(omittedLine({ flags: 1 }, { items: 2, facts: 1 }, true)).toBe(
            "1 flag not shown: not in the pack's catalogue. 2 items and 1 fact not shown: over the prompt's size limit.",
        );
    });

    it('CHAT-08: with no pack loaded, says so rather than blaming its catalogue', () => {
        expect(omittedLine({ items: 2 }, {}, false)).toBe(
            '2 items not shown: no game pack loaded.',
        );
    });
});
