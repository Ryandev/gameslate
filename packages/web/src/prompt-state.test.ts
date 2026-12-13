import type { GameManifest, GameState, HintGraph, PackData } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import {
    PROMPT_ACTORS_MAX,
    PROMPT_FACTS_MAX_CHARS,
    PROMPT_STATE_MAX_CHARS,
    omittedLine,
} from './prompt-state.js';
import { buildSpoilerSafeSystemPrompt } from './system-prompt.js';
import { hint, oneLayerMap, packData, state as makeState } from './testing/fixtures.js';

/*
 * CHAT-08 (security audit M4): the prompt's LIVE_STATE carries only what the installed pack data
 * names, by its names, with the pack's free text bounded and the whole block capped.
 */

const MAX_KEYS = 4000;
const MAX_ID_CHARS = 200;
/* a key as long as the state allows, unlike any word the prompt writes itself */
const secret = (i: number) => `leak${i}_`.padEnd(MAX_ID_CHARS, 'Q');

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
    items: [{ id: 'sword', label: 'Kokiri Sword' }],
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

function promptFor(state: GameState, over: { pack?: PackData; progressFacts?: string[] } = {}) {
    return buildSpoilerSafeSystemPrompt({
        manifest,
        hintGraph: hints,
        state,
        recentEvents: [],
        maxTier: 2,
        categoryShown: () => true,
        pack,
        ...over,
    });
}

/* the LIVE_STATE JSON as the prompt writes it */
function block(prompt: string): string {
    const start = prompt.indexOf('LIVE_STATE:\n') + 'LIVE_STATE:\n'.length;
    return prompt.slice(start).split('\n\n')[0] ?? '';
}
const live = (prompt: string) =>
    JSON.parse(block(prompt)) as {
        inventory: unknown;
        equipped: string;
        flags: Record<string, boolean>;
        allObjectivesStatus: Record<string, string>;
        progressFacts?: string[];
        activeEnemiesInArea?: string[];
        recentEvents: string[];
        notShown?: string;
    };

const many = <T>(n: number, f: (i: number) => T) => Array.from({ length: n }, (_, i) => f(i));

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
            pack,
        });
        expect(prompt).not.toContain('leak');
        expect(live(prompt).notShown).toBe(
            "4001 items, 10 objectives and 3 recent events not shown: not in the pack's catalogue.",
        );
    });

    it('CHAT-08: flags the pack reads and items it names appear, items by their names', () => {
        const s = makeState({
            flags: { is_adult: true, bridge_down: false, [secret(0)]: true },
            inventory: ['sword', 'lamp'],
            equipped: 'sword',
        });
        const state = live(promptFor(s));
        expect(state.flags).toEqual({ is_adult: true, bridge_down: false });
        expect(state.inventory).toEqual(['Kokiri Sword', 'Oil Lamp']);
        expect(state.equipped).toBe('Kokiri Sword');
        expect(state.notShown).toBe("1 flag not shown: not in the pack's catalogue.");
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
        for (const labelChars of [1, 7, 13, 40]) {
            const named = packData({
                items: ids.map(id => ({ id, label: 'n'.repeat(labelChars) })),
            });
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

    it('CHAT-08: a real-sized state fits whole: Paper Mario’s 354 items by name, Zelda’s facts', () => {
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
        expect(omittedLine({}, { flags: 0 })).toBeUndefined();
    });

    it('names both reasons, singular and plural', () => {
        expect(omittedLine({ flags: 1 }, { items: 2, facts: 1 })).toBe(
            "1 flag not shown: not in the pack's catalogue. 2 items and 1 fact not shown: over the prompt's size limit.",
        );
    });
});
