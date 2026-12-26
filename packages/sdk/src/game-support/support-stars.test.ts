import { describe, expect, it } from 'vitest';
import { GameSupportSchema } from './game-support.js';
import {
    checkSupportFileExtras,
    fileFromSupport,
    parseSupportFile,
    type SupportFile,
} from './support-file.js';
import {
    GROUP_WEIGHT_PERCENT,
    STAR_CUTOFFS_PERCENT,
    starsForPercent,
    supportStars,
    supportStarsText,
} from './support-stars.js';
import { renderGameSupportBlock } from './support-render.js';
import { SAMPLE_YAML } from './testing/sample-game.js';
import { parseSupportYaml } from './yaml.js';

type Value = 'yes' | 'partial' | 'not_yet' | 'not_in_this_game';

const sample = (): SupportFile =>
    fileFromSupport(GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML)));

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

/* a copy of the record with each named feature set, read back through the schema */
function withFeatures(changes: Record<string, Value>, extra: Record<string, unknown> = {}) {
    const copy: unknown = JSON.parse(JSON.stringify(sample()));
    guardRecord(copy);
    for (const [path, value] of Object.entries(changes)) {
        const keys = path.split('.');
        const last = keys.pop() ?? '';
        let node: unknown = copy;
        for (const key of keys) {
            guardRecord(node);
            if (!isRecord(node[key])) node[key] = {};
            node = node[key];
        }
        guardRecord(node);
        node[last] = value;
    }
    return parseSupportFile(JSON.stringify({ ...copy, ...extra }));
}

function guardRecord(v: unknown): asserts v is Record<string, unknown> {
    if (!isRecord(v)) throw new Error('not a record');
}

const GROUP_PATHS = {
    map: [
        'map.controls.panZoom',
        'map.controls.rotate2d',
        'map.controls.tilt3d',
        'map.player.position',
        'map.player.heading',
        'map.player.roomOrFloor',
        'map.pins.exits',
        'map.pins.collectiblesOrItems',
        'map.pins.objectives',
        'map.pins.pointsOfInterest',
        'map.pins.autoHideCollected',
        'map.pins.customNotes',
        'map.pins.wayfinding',
    ],
    items: ['panels.inventory.equipment', 'panels.inventory.counters'],
    missions: [
        'panels.missions.main',
        'panels.missions.side',
        'panels.missions.collectibles',
        'panels.timelines',
    ],
    chat: [
        'panels.ai.stateFacts',
        'panels.ai.chips',
        'panels.ai.curatedHints',
        'panels.ai.wayfindNudges',
    ],
} as const;

const all = (value: Value): Record<string, Value> => {
    const out: Record<string, Value> = {};
    for (const paths of Object.values(GROUP_PATHS)) for (const p of paths) out[p] = value;
    return out;
};

/* every feature yes, the inventory's item list full and a reference section present */
const perfect = (extra: Record<string, unknown> = {}) => withFeatures(all('yes'), extra);

describe('the stars: the score', () => {
    it('SUPPORT-11: yes is 1, partial a half, not_yet 0, and the weights are 50/15/15/15/5', () => {
        expect(GROUP_WEIGHT_PERCENT).toEqual({
            map: 50,
            items: 15,
            missions: 15,
            ref: 15,
            chat: 5,
        });
        expect(supportStars(perfect()).percent).toBe(100);
        /* the map alone at half: 25 of the 100 points, the other four groups whole */
        const halfMap = withFeatures({
            ...all('yes'),
            ...Object.fromEntries(GROUP_PATHS.map.map(p => [p, 'partial' as const])),
        });
        expect(supportStars(halfMap).percent).toBe(75);
        const noChat = withFeatures({
            ...all('yes'),
            ...Object.fromEntries(GROUP_PATHS.chat.map(p => [p, 'not_yet' as const])),
        });
        expect(supportStars(noChat).percent).toBe(95);
        /* a partial counts half: Items has three features (the item list, equipment, counters) */
        const items = withFeatures({
            ...all('yes'),
            'panels.inventory.counters': 'partial',
        });
        expect(supportStars(items).percent).toBeCloseTo(100 - 15 * (0.5 / 3), 9);
    });

    it('SUPPORT-11: a group that is all not_in_this_game drops out and the rest are scaled up', () => {
        const reasons = Object.fromEntries(
            GROUP_PATHS.chat.map(p => [p, 'a puzzle game has nothing to ask']),
        );
        const noChat = withFeatures(
            Object.fromEntries(
                [...Object.keys(all('yes'))].map(p => [
                    p,
                    GROUP_PATHS.chat.some(c => c === p) ? 'not_in_this_game' : 'yes',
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
                        ? 'not_in_this_game'
                        : GROUP_PATHS.map.some(m => m === p)
                          ? 'not_yet'
                          : 'yes',
                ]),
            ),
            { notInGameReasons: reasons },
        );
        /* 45 of the 95 left is 100 - 50/95 */
        expect(supportStars(half).percent).toBeCloseTo((45 / 95) * 100, 9);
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
        /* nothing yes but the item list and the reference: Items 1/3 of 15, Ref 15 */
        const low = supportStars(withFeatures(all('not_yet')));
        expect(low.percent).toBeCloseTo(20, 9);
        expect(low.stars).toBe(1);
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
        expect(checkSupportFileExtras(future, '2026-12-26')).toEqual([
            'playthrough.date 2026-12-30 is in the future (today is 2026-12-26)',
        ]);
        expect(checkSupportFileExtras(future, '2026-12-30')).toEqual([]);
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
    const naChanges: Record<string, Value> = { 'map.controls.tilt3d': 'not_in_this_game' };

    it('SUPPORT-14: a not_in_this_game with no reason is refused, naming it', () => {
        expect(() => withFeatures(naChanges)).toThrow(/notInGameReasons.*map\.controls\.tilt3d/);
        expect(() =>
            withFeatures(naChanges, { notInGameReasons: { 'map.controls.tilt3d': '  ' } }),
        ).toThrow(/map\.controls\.tilt3d/);
        expect(() =>
            withFeatures(naChanges, { notInGameReasons: { 'map.controls.tilt3d': 'flat' } }),
        ).toThrow(/map\.controls\.tilt3d/);
    });

    it('SUPPORT-14: a reason for a feature that is not not_in_this_game is refused', () => {
        expect(() =>
            withFeatures({}, { notInGameReasons: { 'map.controls.panZoom': 'no need for this' } }),
        ).toThrow(/map\.controls\.panZoom/);
    });

    it('SUPPORT-14: a reason of a few words is accepted', () => {
        const file = withFeatures(naChanges, {
            notInGameReasons: { 'map.controls.tilt3d': 'the board is flat' },
        });
        expect(file.notInGameReasons['map.controls.tilt3d']).toBe('the board is flat');
    });
});

describe('what the stars say', () => {
    it('SUPPORT-15: returns the stars, the percent, what is not yes by name, and what is not in the game', () => {
        const file = withFeatures(
            { ...all('yes'), 'map.controls.tilt3d': 'not_yet', 'panels.timelines': 'partial' },
            {},
        );
        const result = supportStars(file);
        expect(result.stars).toBe(4.5);
        expect(result.percent).toBeGreaterThan(88);
        expect(result.missing).toContain('3D tilt');
        expect(result.missing).toContain('Timelines');
        expect(result.missing).not.toContain('Pan and zoom');
        const na = withFeatures(
            { ...all('yes'), 'map.controls.tilt3d': 'not_in_this_game' },
            { notInGameReasons: { 'map.controls.tilt3d': 'the board is flat' } },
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

    it('SUPPORT-15: a missing feature that is the reference list is named', () => {
        const base = withFeatures(all('yes'));
        const none = parseSupportFile(
            JSON.stringify({ ...base, panels: { ...base.panels, reference: [] } }),
        );
        expect(supportStars(none).missing).toContain('Reference');
    });
});

describe('the README block', () => {
    it('SUPPORT-16: carries its stars line and what is not in the game with the reason', () => {
        const file = withFeatures(
            {
                ...all('yes'),
                'map.controls.tilt3d': 'not_in_this_game',
                'panels.timelines': 'not_yet',
            },
            { notInGameReasons: { 'map.controls.tilt3d': 'the board is flat' } },
        );
        const block = renderGameSupportBlock(file);
        expect(block).toContain(`**${supportStarsText(supportStars(file))}**`);
        expect(block).toContain('Not in this game: 3D tilt (the board is flat)');
    });
});
