import { describe, expect, it } from 'vitest';
import type { SpotContext } from './spotHint.js';
import { buildSpotHint, spotQuestion, whereFromPlayer } from './spotHint.js';
import { EVERYTHING_SCOPE } from '../spoilers/spoiler-scope.js';
import { hint, hintGraph, pin, state } from '../testing/fixtures.js';

function ctx(over: Partial<SpotContext> = {}): SpotContext {
    return {
        gameState: state(),
        hintGraph: null,
        diffRanks: undefined,
        objectives: new Map(),
        shuffled: false,
        spoilers: EVERYTHING_SCOPE,
        manualDoneForGame: new Set(),
        pinRules: [],
        pinCategories: [],
        checkNotes: null,
        locName: 'Forest Temple',
        activeObjectives: [],
        ...over,
    };
}

describe('SPOILERS-15: the card hint follows the level (#1422)', () => {
    const graph = hintGraph(hint('h', 'Go up.', 'Try the Deep Cave.'));
    const scope = (level: 'found' | 'left') => ({
        ...EVERYTHING_SCOPE,
        level,
        namesUnseen: (text: string) => text.includes('Deep Cave'),
    });
    it('keeps the parts before one naming something unseen, and none at "found"', () => {
        const left = buildSpotHint(ctx({ hintGraph: graph, spoilers: scope('left') }), null);
        expect(left.tier1).toBe('Go up.');
        expect(left.tier2).toBeUndefined();
        const found = buildSpotHint(ctx({ hintGraph: graph, spoilers: scope('found') }), null);
        expect(found.tier1).toBe('Explore Forest Temple with your current equipment.');
    });
});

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

    /* its objective gates can't be read before the manifest loads */
    it('offers no registry hint before the manifest loads', () => {
        const early = ctx({ hintGraph: hintGraph(hint('h', 'Go up.')), objectives: undefined });
        expect(buildSpotHint(early, null).tier1).toBe(
            'Explore Forest Temple with your current equipment.',
        );
    });

    it('MAP-62: an opened pin of a still-a-place category keeps its own text, not the collected line', () => {
        const door = pin('door', {
            category: 'doors',
            collectedBy: { flag: 'opened' },
            context: 'Needs the Blue Keycard.',
        });
        const doors = [{ id: 'doors', label: 'Doors', shownByDefault: true, stillAPlace: true }];
        const opened = ctx({ gameState: state({ flags: { opened: true } }), pinCategories: doors });
        expect(buildSpotHint(opened, door).tier1).toBe('Needs the Blue Keycard.');
        const bare = buildSpotHint(opened, pin('door', { ...door, context: undefined }));
        expect(bare.tier1).toBe('Opened.');
        /* a category that is no place keeps the done line, in its category's word (#144), and
         * its context follows (MAP-192) */
        expect(buildSpotHint(ctx({ gameState: opened.gameState }), door).tier1).toBe(
            'Opened. Needs the Blue Keycard.',
        );
    });

    it('MAP-305: the done line names the tick, never says the pin was "opened" or "collected"', () => {
        const potion = pin('potion', { category: 'potions', collectedBy: { has: 'bow' } });
        const state1 = state({ inventory: ['bow'] });
        for (const word of ['Opened', 'Collected', 'Activated', 'Unlocked'] as const) {
            const cats = [
                { id: 'potions', label: 'Potions', shownByDefault: true, doneWord: word },
            ];
            const got = buildSpotHint(ctx({ gameState: state1, pinCategories: cats }), potion);
            expect(got.tier1).toBe(`${word}.`);
            const holding = buildSpotHint(
                ctx({ gameState: state1, pinCategories: cats }),
                pin('potion', {
                    category: 'potions',
                    collectedBy: { has: 'bow' },
                    holds: 'Tonic.',
                }),
            );
            expect(holding.tier1).toBe(`${word}. Tonic.`);
        }
    });

    it('MAP-192: the card of a pin the game ticked says what it held, after that it is done', () => {
        const chest = pin('chest', { collectedBy: { has: 'bow' }, context: 'Holds Tonic.' });
        const got = buildSpotHint(ctx({ gameState: state({ inventory: ['bow'] }) }), chest);
        expect(got.tier1).toBe('Opened. Holds Tonic.');
        /* context the level kept back is not on the pin it is handed */
        const held = buildSpotHint(
            ctx({ gameState: state({ inventory: ['bow'] }) }),
            pin('chest', { collectedBy: { has: 'bow' } }),
        );
        expect(held.tier1).toBe('Opened.');
    });

    it("SPOILERS-45: the card says a pin's context and then its holds line", () => {
        const sealed = pin('chest', {
            context: 'Read 600 / 1000 A.D. as the two eras.',
            holds: 'Holds Tonic.',
        });
        expect(buildSpotHint(ctx(), sealed).tier1).toBe(
            'Read 600 / 1000 A.D. as the two eras. Holds Tonic.',
        );
        const found = pin('chest', { ...sealed, collectedBy: { has: 'bow' } });
        expect(buildSpotHint(ctx({ gameState: state({ inventory: ['bow'] }) }), found).tier1).toBe(
            'Opened. Read 600 / 1000 A.D. as the two eras. Holds Tonic.',
        );
        const onlyHolds = pin('chest', { holds: 'Holds Tonic.' });
        expect(buildSpotHint(ctx(), onlyHolds).tier1).toBe('Holds Tonic.');
    });

    it('says a collected or hand-marked pin is done before anything else', () => {
        const chest = pin('chest', { collectedBy: { has: 'bow' } });
        const got = buildSpotHint(ctx({ gameState: state({ inventory: ['bow'] }) }), chest);
        expect(got.tier1).toBe('Opened.');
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
        expect(buildSpotHint(ctx(), pin('sage', { kind: 'npc' })).tier1).toBe('');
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

    it("MAP-48: the fallback line says the word of the pin's category, Opened by default", () => {
        const emblem = pin('emblem', { category: 'emblems', collectedBy: { flag: 'e1' } });
        const categories = [
            {
                id: 'emblems',
                label: 'Emblems',
                shownByDefault: true,
                doneWord: 'Collected' as const,
            },
        ];
        /* the stock line names no done word (MAP-354); the word is the tick's, once the game sets it */
        const ticked = state({ flags: { e1: true } });
        expect(
            buildSpotHint(ctx({ gameState: ticked, pinCategories: categories }), emblem).tier1,
        ).toBe('Collected.');
        expect(buildSpotHint(ctx({ gameState: ticked }), emblem).tier1).toBe('Opened.');
        expect(buildSpotHint(ctx({ pinCategories: categories }), emblem).tier1).toBe(
            'In Forest Temple.',
        );
    });

    it("MAP-103: the done sentence uses the pin's category's word", () => {
        const boss = pin('boss', { category: 'bosses', collectedBy: { has: 'bow' } });
        const categories = [
            { id: 'bosses', label: 'Bosses', shownByDefault: true, doneWord: 'Beaten' as const },
        ];
        const got = buildSpotHint(
            ctx({ gameState: state({ inventory: ['bow'] }), pinCategories: categories }),
            boss,
        );
        expect(got.tier1).toBe('Beaten.');
    });

    it("MAP-103: a person's or enemy's own text wins over the stock line, which stays without one", () => {
        for (const kind of ['npc', 'enemy'] as const) {
            expect(buildSpotHint(ctx(), pin('x', { kind, context: 'Sells maps.' })).tier1).toBe(
                'Sells maps.',
            );
        }
        const checkNotes = { temple: { sage: { name: 'Sage', needs: [['Bow']] } } };
        expect(buildSpotHint(ctx({ checkNotes }), pin('sage', { kind: 'npc' })).tier1).toMatch(
            /^Needs: Bow/,
        );
    });

    it('MAP-354: the stock line of an enemy or a person says what and where, not what to tap', () => {
        const enemy = buildSpotHint(ctx(), pin('x', { kind: 'enemy', label: 'Odolwa' })).tier1;
        expect(enemy).toBe('Enemy in Forest Temple.');
        const away = ctx({ locName: undefined });
        expect(buildSpotHint(away, pin('x', { kind: 'enemy' })).tier1).toBe('Enemy in this area.');
        expect(enemy).not.toMatch(/Ask AI|Mark|tap/);
    });

    it('MAP-652: a person with no text from the pack has no line, and none says NPC', () => {
        const bare = buildSpotHint(ctx(), pin('y', { kind: 'npc', label: 'Postman' }));
        expect(bare.tier1).toBe('');
        expect(bare.title).toBe('Postman');
        const told = pin('z', { kind: 'npc', label: 'Postman', context: 'Sells masks.' });
        expect(buildSpotHint(ctx(), told).tier1).toBe('Sells masks.');
        const wants = { temple: { z: { name: 'Postman', needs: [['Hookshot']] } } };
        const needy = buildSpotHint(ctx({ checkNotes: wants }), pin('z', { kind: 'npc' }));
        expect(needy.tier1).toBe('Needs: Hookshot.');
        for (const line of [bare.tier1, needy.tier1]) expect(line).not.toMatch(/NPC/);
    });

    it('MAP-354: any other pin says only where it is, and an exit says it is one', () => {
        const chest = buildSpotHint(ctx(), pin('c', { label: 'Chest' })).tier1;
        const exit = buildSpotHint(ctx(), pin('e', { kind: 'exit', label: 'Stairs' })).tier1;
        expect(chest).toBe('In Forest Temple.');
        expect(exit).toBe('Exit in Forest Temple.');
        const away = ctx({ locName: undefined });
        expect(buildSpotHint(away, pin('c', { label: 'Chest' })).tier1).toBe('In this area.');
        for (const line of [chest, exit]) expect(line).not.toMatch(/Ask AI|Mark|tap|Chest|Stairs/);
    });

    it('MAP-362: a need ends the line, for a pin, an exit and a goal pin', () => {
        const checkNotes = { temple: { e: { name: 'Door', needs: [['Hookshot']] } } };
        for (const kind of [undefined, 'exit', 'enemy'] as const) {
            const line = buildSpotHint(ctx({ checkNotes }), pin('e', { kind })).tier1;
            expect(line).toBe('Needs: Hookshot.');
        }
    });

    it("MAP-103: an enemy's needs win over its own context and the stock line", () => {
        const checkNotes = { temple: { wolfos: { name: 'Wolfos', needs: [['Bow']] } } };
        const foe = pin('wolfos', { kind: 'enemy', context: 'Weak to fire.' });
        expect(buildSpotHint(ctx({ checkNotes }), foe).tier1).toMatch(/^Needs: Bow/);
        expect(buildSpotHint(ctx({ checkNotes }), pin('wolfos', { kind: 'enemy' })).tier1).toMatch(
            /^Needs: Bow/,
        );
    });

    it('MAP-46: a goal pin says its goal and then its own text, never the goal in place of it', () => {
        const s = state({ objectiveProgress: { rings: { current: 2, target: 5 } } });
        const active = [{ id: 'rings', label: 'Find rings' }];
        const goal = 'Linked to stage goal: Find rings (2/5 done — 3 remaining).';
        const withContext = buildSpotHint(
            ctx({ gameState: s, activeObjectives: active }),
            pin('ring', { requiresObjective: 'rings', context: 'Behind the waterfall.' }),
        );
        expect(withContext.tier1).toBe(`${goal} Behind the waterfall.`);
        const checkNotes = { temple: { ring: { name: 'Ring', needs: [['Bow']] } } };
        const withNeeds = buildSpotHint(
            ctx({ gameState: s, activeObjectives: active, checkNotes }),
            pin('ring', { requiresObjective: 'rings' }),
        );
        expect(withNeeds.tier1).toBe(`${goal} Needs: Bow.`);
    });

    it('MAP-46: a goal pin already collected keeps the collected line alone', () => {
        const s = state({ objectiveProgress: { rings: { current: 2, target: 5 } } });
        const res = buildSpotHint(
            ctx({
                gameState: s,
                activeObjectives: [{ id: 'rings', label: 'Find rings' }],
                manualDoneForGame: new Set(['temple:ring']),
            }),
            pin('ring', { requiresObjective: 'rings', context: 'Behind the waterfall.' }),
        );
        expect(res.tier1).toBe(
            'You marked ring as done. Tap "Mark uncollected" below if you still need it.',
        );
    });

    it('titles a pin from its check note and states what it needs', () => {
        const checkNotes = { temple: { chest_3: { name: 'Map Chest', needs: [['Bow']] } } };
        const res = buildSpotHint(ctx({ checkNotes }), pin('chest_3'));
        expect(res.title).toBe('Map Chest');
        expect(res.tier1).toBe('Needs: Bow.');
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
            lm: pin('chest_3'),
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
                category: 'secrets',
                context:
                    "Secret 2 of 3 (sector 86). It's west of the Shotgun. Through a hidden door: press Use on it.",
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
        /* the card may cut how it opens; the AI gets it */
        expect(q).toContain('Through a hidden door: press Use on it.');
    });
});

describe('spot card text from the map data', () => {
    const CONTEXT =
        "Hidden room 2 of 6 (sector 9). It's about 5 m west of the Backpack. Through a fake wall: press Use on it.";
    const pinCategories = [
        { id: 'hidden_rooms', label: 'Hidden rooms', shownByDefault: false, cardSentences: 2 },
        { id: 'teasers', label: 'Teasers', shownByDefault: true, cardSentences: 1 },
        { id: 'switches', label: 'Switches', shownByDefault: true },
        /* no id is special: the core once cut every `secrets` pin, whatever its pack said */
        { id: 'secrets', label: 'Secrets', shownByDefault: true },
    ];
    it.each([
        [
            'a category with cardSentences cuts it to that many',
            'hidden_rooms',
            "Hidden room 2 of 6 (sector 9). It's about 5 m west of the Backpack.",
        ],
        ['a smaller cardSentences cuts more', 'teasers', 'Hidden room 2 of 6 (sector 9).'],
        ['a category without cardSentences shows it all', 'switches', CONTEXT],
        ['a pin with no category shows it all', undefined, CONTEXT],
        ["a category the pack doesn't declare shows it all", 'unlisted', CONTEXT],
        ['a category named secrets without cardSentences shows it all', 'secrets', CONTEXT],
    ])("%s of a pin's context", (_, category, card) => {
        const lm = pin('p', { category, context: CONTEXT });
        expect(buildSpotHint(ctx({ pinCategories }), lm).tier1).toBe(card);
    });

    /* unknown pack: how much a category shows is unknown, so its pins' context may be a spoiler */
    it.each([
        ['a categorised pin shows no context', 'hidden_rooms', 'In Forest Temple.'],
        ['a pin with no category shows it all', undefined, CONTEXT],
    ])('while the pack is unknown, %s', (_, category, start) => {
        const lm = pin('p', { category, context: CONTEXT });
        const card = buildSpotHint(ctx({ pinCategories: undefined }), lm).tier1;
        expect(card.startsWith(start)).toBe(true);
        if (category) expect(card).not.toContain('Hidden room');
    });

    it.each([
        ['a decimal', 'About 5.5 m west. Press Use.', 1, 'About 5.5 m west.'],
        [
            'no trailing full stop',
            'In sector 9. Press Use on it',
            2,
            'In sector 9. Press Use on it',
        ],
        ['a question mark', 'Hear that? Shoot the wall.', 1, 'Hear that?'],
        ['an exclamation mark', 'Look up! A ledge. Jump.', 2, 'Look up! A ledge.'],
        ['more sentences asked for than there are', 'In sector 9. West.', 5, 'In sector 9. West.'],
        ['no full stop at all', 'In sector 9 behind the wall', 1, 'In sector 9 behind the wall'],
        ['a run of spaces', 'Go west.   Then north. Stop.', 1, 'Go west.'],
        ['a line break', 'Go west.\nThen north. Stop.', 2, 'Go west. Then north.'],
        ['doubled marks', 'Really?! Yes.. Go on.', 2, 'Really?! Yes..'],
        ['a full stop with no space after it', 'See v1.2.3 now. Go.', 1, 'See v1.2.3 now.'],
        ['surrounding space', '  Go west. Then north.  ', 1, 'Go west.'],
    ])('BROWSER-11: cuts after whole sentences, with %s', (_, context, cardSentences, card) => {
        const categories = [{ id: 'c', label: 'C', shownByDefault: true, cardSentences }];
        const lm = pin('p', { category: 'c', context });
        expect(buildSpotHint(ctx({ pinCategories: categories }), lm).tier1).toBe(card);
    });
});
