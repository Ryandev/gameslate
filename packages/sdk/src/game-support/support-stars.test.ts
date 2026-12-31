import { describe, expect, it } from 'vitest';
import { type FeatureValue } from './support-features.js';
import { checkSupportFileExtras } from './support-file.js';
import {
    GROUP_WEIGHT_PERCENT,
    STAR_CUTOFFS_PERCENT,
    starsForPercent,
    supportEntryText,
    supportGroupCount,
    supportGroups,
    supportStars,
    supportStarsText,
} from './support-stars.js';
import { renderGameSupportBlock } from './support-render.js';
import { allIn, idsOf, withFeatures } from './testing/sample-file.js';

type Value = FeatureValue;
const all = allIn;
/* what the app gives every game cannot be marked down */
const GROUP_PATHS = {
    map: idsOf('map').filter(id => id !== 'map.follow' && id !== 'map.notes'),
    chat: idsOf('chat'),
};

/* every feature yes: the schema fills the rest in */
const perfect = (extra: Record<string, unknown> = {}) => withFeatures(all('yes'), extra);

describe('the stars: the score', () => {
    it('SUPPORT-11: yes is 1, partial a half, no 0, and the weights are 50/15/15/15/5', () => {
        expect(GROUP_WEIGHT_PERCENT).toEqual({
            map: 50,
            items: 15,
            missions: 15,
            ref: 15,
            chat: 5,
        });
        expect(supportStars(perfect()).percent).toBe(100);
        /* the map at half but for what the app gives (2 of 32): the other four groups whole */
        const halfMap = withFeatures({
            ...all('yes'),
            ...Object.fromEntries(GROUP_PATHS.map.map(p => [p, 'partial' as const])),
        });
        expect(supportStars(halfMap).percent).toBeCloseTo(50 + 50 * (17 / 32), 9);
        const noChat = withFeatures({
            ...all('yes'),
            ...Object.fromEntries(GROUP_PATHS.chat.map(p => [p, 'no' as const])),
        });
        expect(supportStars(noChat).percent).toBe(95);
        /* a partial counts half: Items has nine features */
        const items = withFeatures({ ...all('yes'), 'items.counts': 'partial' });
        expect(supportStars(items).percent).toBeCloseTo(100 - 15 * (0.5 / 9), 9);
    });

    it('SUPPORT-11: a group that is all not_in_this_game has no points in the total', () => {
        const reasons = Object.fromEntries(
            GROUP_PATHS.chat.map(p => [p, 'a puzzle game has nothing to ask']),
        );
        const noChat = withFeatures(
            Object.fromEntries(
                [...Object.keys(all('yes'))].map(p => [
                    p,
                    GROUP_PATHS.chat.some(c => c === p) ? 'na' : 'yes',
                ]),
            ),
            { notInGameReasons: reasons },
        );
        /* 95 points of 95 available, not 95 of 100 */
        expect(supportStars(noChat).percent).toBe(100);
        const half = withFeatures(
            Object.fromEntries(
                Object.keys(all('yes')).map(p => [
                    p,
                    GROUP_PATHS.chat.some(c => c === p)
                        ? 'na'
                        : GROUP_PATHS.map.some(m => m === p)
                          ? 'no'
                          : 'yes',
                ]),
            ),
            { notInGameReasons: reasons },
        );
        /* the map holds only what the app gives (2 of 32): 3.125 + 45 of the 95 left */
        expect(supportStars(half).percent).toBeCloseTo(((3.125 + 45) / 95) * 100, 9);
    });
});

describe('the stars: the cut-offs', () => {
    const CUTS: [number, number][] = [
        [95, 5],
        [88, 4.5],
        [78, 4],
        [68, 3.5],
        [56, 3],
        [45, 2.5],
        [34, 2],
        [23, 1.5],
        [12, 1],
    ];

    it('SUPPORT-12: every cut-off is earned at its percent and not just under it', () => {
        expect(STAR_CUTOFFS_PERCENT).toEqual(
            CUTS.map(([minPercent, stars]) => ({ minPercent, stars })),
        );
        for (const [percent, stars] of CUTS) {
            expect(starsForPercent(percent, true), `at ${percent}`).toBe(stars);
            const below = CUTS.find(([, s]) => s < stars);
            expect(starsForPercent(percent - 0.01, true), `just under ${percent}`).toBe(
                below?.[1] ?? 0.5,
            );
        }
    });

    it('SUPPORT-12: anything above 0 is half a star, and 0 is none', () => {
        expect(starsForPercent(0.01, true)).toBe(0.5);
        expect(starsForPercent(0, true)).toBe(0);
    });

    it('SUPPORT-12: a whole record lands on the cut-off its score is at', () => {
        /* nothing yes but what the app gives every game: 2 of the Map's 32 */
        const low = supportStars(withFeatures(all('no')));
        expect(low.percent).toBeCloseTo((50 * 2) / 32, 9);
        expect(low.stars).toBe(0.5);
        expect(supportStars(perfect()).stars).toBe(4.5);
    });
});

describe('the stars: the playthrough limit', () => {
    it('SUPPORT-13: 5 stars need a playthrough, and without one a game stops at 4.5', () => {
        expect(starsForPercent(100, false)).toBe(4.5);
        expect(starsForPercent(95, false)).toBe(4.5);
        expect(starsForPercent(95, true)).toBe(5);
        expect(starsForPercent(94.99, false)).toBe(4.5);
        expect(supportStars(perfect()).stars).toBe(4.5);
        expect(supportStars(perfect({ playthrough: { date: '2026-12-20' } })).stars).toBe(5);
    });

    it('SUPPORT-13: a playthrough dated after today does not lift the limit, and is a problem', () => {
        const future = perfect({ playthrough: { date: '2026-12-30' } });
        expect(supportStars(future, '2026-12-30').stars).toBe(5);
        const early = supportStars(future, '2026-12-26');
        expect(early.stars).toBe(4.5);
        expect(early.needsPlaythrough).toBe(true);
        const dated = (today: string) =>
            checkSupportFileExtras(future, today).filter(p => p.startsWith('playthrough'));
        expect(dated('2026-12-26')).toEqual([
            'playthrough.date 2026-12-30 is in the future (today is 2026-12-26)',
        ]);
        expect(dated('2026-12-30')).toEqual([]);
    });

    it('SUPPORT-13: a playthrough is not dated before 2020-01-01', () => {
        expect(() => perfect({ playthrough: { date: '2019-12-31' } })).toThrow(/playthrough/);
        expect(supportStars(perfect({ playthrough: { date: '2020-01-01' } })).stars).toBe(5);
    });

    it('SUPPORT-13: a playthrough has a real date', () => {
        for (const date of ['yesterday', '2026-13-01', '2026-02-30', '']) {
            expect(() => perfect({ playthrough: { date } }), date).toThrow(/playthrough/);
        }
    });
});

describe('not in this game', () => {
    const naChanges: Record<string, Value> = { 'map.tilt3d': 'na' };

    it('SUPPORT-14: a not_in_this_game with no reason is refused, naming it', () => {
        expect(() => withFeatures(naChanges)).toThrow(/notInGameReasons.*map\.tilt3d/);
        expect(() => withFeatures(naChanges, { notInGameReasons: { 'map.tilt3d': '  ' } })).toThrow(
            /map\.tilt3d/,
        );
        expect(() =>
            withFeatures(naChanges, { notInGameReasons: { 'map.tilt3d': 'flat' } }),
        ).toThrow(/map\.tilt3d/);
    });

    it('SUPPORT-14: a reason for a feature that is not not_in_this_game is refused', () => {
        expect(() =>
            withFeatures({}, { notInGameReasons: { 'map.rotate': 'no need for this' } }),
        ).toThrow(/map\.rotate/);
    });

    it('SUPPORT-14: a reason of a few words is accepted', () => {
        const file = withFeatures(naChanges, {
            notInGameReasons: { 'map.tilt3d': 'the board is flat' },
        });
        expect(file.notInGameReasons['map.tilt3d']).toBe('the board is flat');
    });
});

describe('what the stars say', () => {
    it('SUPPORT-15: returns the stars, the percent, what is not yes by name, and what is not in the game', () => {
        const file = withFeatures(
            { ...all('yes'), 'map.tilt3d': 'no', 'missions.timeline': 'partial' },
            {},
        );
        const result = supportStars(file);
        expect(result.stars).toBe(4.5);
        expect(result.percent).toBeGreaterThan(88);
        expect(result.missing).toContain('3D tilt');
        expect(result.missing).toContain('Timeline or best results');
        expect(result.missing).not.toContain('Rotate');
        const na = withFeatures(
            { ...all('yes'), 'map.tilt3d': 'na' },
            { notInGameReasons: { 'map.tilt3d': 'the board is flat' } },
        );
        expect(supportStars(na).notInGame).toEqual([
            { name: '3D tilt', reason: 'the board is flat' },
        ]);
        expect(supportStars(na).missing).not.toContain('3D tilt');
    });

    it('SUPPORT-15: the popup text reads "4.5 stars: 91%. Not yet: 3D tilt, ..."', () => {
        expect(
            supportStarsText({
                stars: 4.5,
                percent: 91.4,
                missing: ['3D tilt', 'Fog of war'],
                notInGame: [],
                needsPlaythrough: false,
            }),
        ).toBe('4.5 stars: 91%. Not yet: 3D tilt, Fog of war');
        expect(
            supportStarsText({
                stars: 5,
                percent: 100,
                missing: [],
                notInGame: [],
                needsPlaythrough: false,
            }),
        ).toBe('5 stars: 100%');
        expect(
            supportStarsText({
                stars: 1,
                percent: 12,
                missing: ['Map'],
                notInGame: [],
                needsPlaythrough: false,
            }),
        ).toBe('1 star: 12%. Not yet: Map');
    });

    it('SUPPORT-15: the percent shown never reaches a cut-off the stars did not (rounded down)', () => {
        const text = supportStarsText({
            stars: 4,
            percent: 87.9,
            missing: [],
            notInGame: [],
            needsPlaythrough: false,
        });
        expect(text).toBe('4 stars: 87%');
    });
});

describe('the README block', () => {
    it('SUPPORT-16: carries its stars line and what is not in the game with the reason', () => {
        const file = withFeatures(
            {
                ...all('yes'),
                'map.tilt3d': 'na',
                'missions.timeline': 'no',
            },
            { notInGameReasons: { 'map.tilt3d': 'the board is flat' } },
        );
        const block = renderGameSupportBlock(file);
        expect(block).toContain(`**${supportStarsText({ ...supportStars(file), missing: [] })}**`);
        expect(block).toContain(
            'Map 31 of 31, Items 9 of 9, Missions 7 of 8, Manual 14 of 14, Chat 3 of 3',
        );
        expect(block).toContain('Not in this game: 3D tilt (the board is flat)');
    });
});

describe('the popup lists', () => {
    it('SUPPORT-25: lists every id by group, na left out, with each group counted', () => {
        const file = withFeatures(
            { ...all('yes'), 'map.tilt3d': 'na', 'map.rotate': 'no', 'map.hybrid': 'partial' },
            { notInGameReasons: { 'map.tilt3d': 'the board is flat' } },
        );
        const groups = supportGroups(file);
        expect(groups.map(g => g.group)).toEqual(['map', 'items', 'missions', 'ref', 'chat']);
        const map = groups[0];
        expect(map?.entries).toHaveLength(31);
        expect(map?.entries.map(e => e.id)).not.toContain('map.tilt3d');
        /* "Map 29 of 31": the yes ones of the listed (a partial and a no are not yet whole) */
        expect(map && supportGroupCount(map)).toBe('Map 29 of 31');
        expect(groups.map(supportGroupCount)).toEqual([
            'Map 29 of 31',
            'Items 9 of 9',
            'Missions 8 of 8',
            'Manual 14 of 14',
            'Chat 3 of 3',
        ]);
        expect(groups.flatMap(g => g.entries)).toHaveLength(65);
    });

    it('SUPPORT-25: writes a no as "not yet" and a partial with its note beside it', () => {
        const file = withFeatures({ ...all('yes'), 'map.rotate': 'no', 'map.hybrid': 'partial' });
        const entries = supportGroups(file).flatMap(g => g.entries);
        const text = (id: string) => entries.filter(e => e.id === id).map(supportEntryText)[0];
        expect(text('map.rotate')).toBe('Rotate: not yet');
        expect(text('map.hybrid')).toBe('Outline over the picture: partial, Not everywhere');
        expect(text('map.outline')).toBe('Outline map');
    });
});

describe('the stars: fixed points per feature', () => {
    /* the rule before the points: each group's mean share, the groups weighted, a group with
     * nothing counted dropped and the rest scaled up */
    const oldPercent = (states: Record<string, FeatureValue>): number => {
        let points = 0;
        let weight = 0;
        for (const group of ['map', 'items', 'missions', 'ref', 'chat'] as const) {
            const counted = idsOf(group).filter(id => states[id] !== 'na');
            if (counted.length === 0) continue;
            const share = counted.reduce(
                (sum, id) => sum + (states[id] === 'yes' ? 1 : states[id] === 'partial' ? 0.5 : 0),
                0,
            );
            points += (GROUP_WEIGHT_PERCENT[group] * share) / counted.length;
            weight += GROUP_WEIGHT_PERCENT[group];
        }
        return (points / weight) * 100;
    };
    const cycle: FeatureValue[] = ['yes', 'partial', 'no', 'yes', 'no', 'partial', 'yes'];
    const mixed = (shift: number): Record<string, FeatureValue> =>
        Object.fromEntries(
            Object.keys(all('yes')).map((id, i) => [
                id,
                id === 'map.follow' || id === 'map.notes'
                    ? 'yes'
                    : (cycle[(i + shift) % cycle.length] ?? 'no'),
            ]),
        );

    it.each([0, 1, 2, 3, 4, 5, 6])(
        'SUPPORT-11: with no na the score is the old rule (mixed record %i)',
        shift => {
            const states = mixed(shift);
            expect(supportStars(withFeatures(states)).percent).toBeCloseTo(oldPercent(states), 9);
        },
    );

    it('SUPPORT-11: a feature the game lacks leaves the total and nothing is scaled up to fill its group', () => {
        /* Map has 32 features worth 50/32 each; one is na, so 31 stay in the total. Chat is all
         * no. The old rule gave the 31 map features 50/31 each: 95 of 100. */
        const states = {
            ...all('yes'),
            ...Object.fromEntries(GROUP_PATHS.chat.map(p => [p, 'no' as const])),
            'map.tilt3d': 'na' as const,
        };
        const file = withFeatures(states, { notInGameReasons: { 'map.tilt3d': 'drawn flat' } });
        const possible = 100 - 50 / 32;
        expect(supportStars(file).percent).toBeCloseTo(((possible - 5) / possible) * 100, 9);
        expect(Math.abs(supportStars(file).percent - 95)).toBeGreaterThan(0.001);
    });

    it('SUPPORT-11: each Map feature is worth 50/32 and each Chat feature 5/3', () => {
        const map = { ...all('yes'), 'map.tilt3d': 'no' as const };
        expect(supportStars(withFeatures(map)).percent).toBeCloseTo(100 - 50 / 32, 9);
        const chat = { ...all('yes'), 'chat.hints': 'no' as const };
        expect(supportStars(withFeatures(chat)).percent).toBeCloseTo(100 - 5 / 3, 9);
    });
});
