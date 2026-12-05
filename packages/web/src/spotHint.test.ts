import { describe, expect, it } from 'vitest';
import type { SpotContext } from './spotHint.js';
import { buildSpotHint, spotQuestion, whereFromPlayer } from './spotHint.js';
import { hint, hintGraph, pin, state } from './testing/fixtures.js';

function ctx(over: Partial<SpotContext> = {}): SpotContext {
    return {
        gameState: state(),
        hintGraph: null,
        diffRanks: undefined,
        shuffled: false,
        manualDoneForGame: new Set(),
        pinRules: [],
        checkNotes: null,
        locName: 'Forest Temple',
        activeObjectives: [],
        ...over,
    };
}

describe('buildSpotHint', () => {
    it('describes the area when no pin is selected, preferring a registry hint', () => {
        expect(buildSpotHint(ctx(), null)).toEqual({
            title: 'Forest Temple',
            tier1: 'Explore Forest Temple with your current equipment.',
            tier2: undefined,
            landmark: undefined,
        });
        const withHint = buildSpotHint(ctx({ hintGraph: hintGraph(hint('h', 'Go up.')) }), null);
        expect([withHint.tier1, withHint.tier2]).toEqual(['Go up.', 'Go up. (clearer)']);
    });

    it('says a collected or hand-marked pin is done before anything else', () => {
        const chest = pin('chest', { collectedBy: { has: 'bow' } });
        const got = buildSpotHint(ctx({ gameState: state({ inventory: ['bow'] }) }), chest);
        expect(got.tier1).toBe('chest is already collected in your live game progress.');
        const marked = buildSpotHint(
            ctx({ manualDoneForGame: new Set(['temple:chest']) }),
            pin('chest'),
        );
        expect(marked.tier1).toMatch(/^You marked chest as done/);
    });

    it("uses the pin's own registry hint, else a line for its kind", () => {
        const goal = pin('boss_door', { requiresObjective: 'open_door' });
        const hinted = buildSpotHint(
            ctx({ hintGraph: hintGraph(hint('open_door_tip', 'Light the torches.')) }),
            goal,
        );
        expect([hinted.tier1, hinted.tier2]).toEqual([
            'Light the torches.',
            'Light the torches. (clearer)',
        ]);
        expect(buildSpotHint(ctx(), pin('wolfos', { kind: 'enemy' })).tier1).toMatch(
            /^Enemy in Forest Temple/,
        );
        expect(buildSpotHint(ctx(), pin('sage', { kind: 'npc' })).tier1).toMatch(
            /^NPC in Forest Temple/,
        );
    });

    it('shows objective progress for a goal pin without a hint', () => {
        const s = state({ objectiveProgress: { rings: { current: 2, target: 5 } } });
        const ring = pin('ring', { requiresObjective: 'rings' });
        const line = buildSpotHint(
            ctx({ gameState: s, activeObjectives: [{ id: 'rings', label: 'Find rings' }] }),
            ring,
        );
        expect(line.tier1).toBe('Linked to stage goal: Find rings (2/5 done — 3 remaining).');
    });

    it('titles a pin from its check note and states what it needs', () => {
        const checkNotes = {
            temple: { chests: { '3': { name: 'Map Chest', needs: [['Bow']] } }, gs: {} },
        };
        const res = buildSpotHint(ctx({ checkNotes }), pin('chest', { chestFlag: 3 }));
        expect(res.title).toBe('Map Chest');
        expect(res.tier1).toBe(
            'Needs: Bow. Ask AI for how to reach it, or Mark route to highlight it.',
        );
    });
});

describe('spotQuestion', () => {
    const base = {
        title: 'Forest Temple',
        lm: undefined,
        customPin: undefined,
        locationTitle: 'Forest Temple',
        note: null,
    };

    it('asks about a personal note, an enemy, an NPC or a plain pin', () => {
        const custom = {
            id: 'n',
            locationId: 'temple',
            layerId: 'f1',
            u: 0,
            v: 0,
            world: [0, 0, 0] as [number, number, number],
            label: 'Weird wall',
            note: 'bombable?',
            createdAt: 0,
        };
        expect(spotQuestion({ ...base, lm: pin('n'), customPin: custom })).toMatch(
            /^Regarding my personal map note "Weird wall" \(bombable\?\)/,
        );
        expect(spotQuestion({ ...base, lm: pin('wolfos', { kind: 'enemy' }) })).toBe(
            'How do I defeat wolfos in Forest Temple using my current inventory?',
        );
        expect(spotQuestion({ ...base, lm: pin('sage', { kind: 'npc' }) })).toMatch(
            /^What is sage's quest/,
        );
        expect(spotQuestion({ ...base, lm: pin('ledge') })).toBe(
            'How do I reach ledge from where I am right now?',
        );
        expect(spotQuestion(base)).toBe('What should I look for around Forest Temple?');
    });

    it("passes on the game's own requirements for a noted check", () => {
        const q = spotQuestion({
            ...base,
            lm: pin('chest', { chestFlag: 3 }),
            note: { name: 'Map Chest', needs: [['Bow']] },
        });
        expect(q).toBe(
            "How do I get the Map Chest in Forest Temple from where I am right now? The game's own logic says it needs: Bow (assuming I can already reach this part of the area). Explain where it is and how to use those.",
        );
    });
});

describe('whereFromPlayer', () => {
    const doom = { unitsPerMeter: 32, northIsPositiveZ: true };
    const zelda = { unitsPerMeter: 20 };
    const at = (x: number, y: number, z: number) => ({ x, y, z, headingDeg: 0 });
    it("says where a pin is in the game's own compass and scale", () => {
        expect(whereFromPlayer(at(0, 0, 0), [320, 0, 320], doom)).toBe(
            'about 14 m north-east of you',
        );
        expect(whereFromPlayer(at(0, 0, 0), [0, 0, 400], zelda)).toBe('about 20 m south of you');
        expect(whereFromPlayer(at(0, 0, 0), [0, 96, -640], doom)).toBe(
            'about 20 m south of you, 3 m higher',
        );
        expect(whereFromPlayer(at(5, 0, 5), [10, 0, 10], doom)).toBe('right where you are');
    });
});

describe('spotQuestion for a pin with map data', () => {
    it('asks about that exact pin, with its facts and where it is from the player', () => {
        const q = spotQuestion({
            title: 'Secret',
            lm: {
                id: 'secret_86',
                label: 'Secret',
                world: [320, 0, 320],
                context: 'Secret 2 of 3 (sector 86).',
            },
            customPin: undefined,
            locationTitle: 'E1M1',
            note: null,
            player: { x: 0, y: 0, z: 0, headingDeg: 0 },
            world: { unitsPerMeter: 32, northIsPositiveZ: true },
        });
        expect(q).toContain('this Secret in E1M1');
        expect(q).toContain('about 14 m north-east of you');
        expect(q).toContain('Secret 2 of 3 (sector 86).');
    });
});

describe('spot card text from the map data', () => {
    const ctx = (lm: Parameters<typeof buildSpotHint>[1]) =>
        buildSpotHint(
            {
                gameState: {
                    phase: 'in_stage',
                    provenance: { source: 'ram', asOf: 0 },
                    locationId: 'm',
                    position: null,
                    inventory: [],
                    objectives: {},
                    flags: {},
                },
                hintGraph: null,
                shuffled: false,
                diffRanks: undefined,
                manualDoneForGame: new Set(),
                pinRules: [],
                checkNotes: null,
                locName: 'E1M2',
                activeObjectives: [],
            },
            lm,
        ).tier1;
    it("shows a switch's description, but only which secret and where for a secret", () => {
        expect(
            ctx({
                id: 'switch_1',
                label: 'Door Switch',
                world: [0, 0, 0],
                context: 'Opens a door right by the Shotgun.',
            }),
        ).toBe('Opens a door right by the Shotgun.');
        expect(
            ctx({
                id: 'secret_9',
                label: 'Secret',
                world: [0, 0, 0],
                category: 'secrets',
                context:
                    "Secret 2 of 6 on this map (sector 9). It's about 5 m west of the Backpack. Through a hidden door: press Use on it.",
            }),
        ).toBe("Secret 2 of 6 on this map (sector 9). It's about 5 m west of the Backpack.");
    });
});
