import { describe, expect, it } from 'vitest';
import { FEATURE_IDS, FEATURE_LIST, type FeatureValue } from '../support-features.js';
import { parseSupportFile, supportScore } from '../support-file.js';
import { renderGameSupportBlock } from '../support-render.js';
import { supportStars } from '../support-stars.js';
import { playerTextProblem } from '../support-text.js';
import { allIn, featuresOf, sampleFile } from '../testing/sample-file.js';
import { findFullFeature, FULL_FEATURE_IDS, FULL_FEATURE_LIST, FULL_GROUPS } from './full-list.js';
import { fullListPercent } from './full-score.js';

const isNew = (id: string) => !FEATURE_IDS.includes(id);
const NEW_IDS = FULL_FEATURE_IDS.filter(isNew);

const entryIn = (state: FeatureValue) => ({
    state,
    ...(state === 'partial' ? { note: 'Not everywhere' } : {}),
    ...(state === 'yes' ? { seen: 'a run of the game' } : {}),
});
const isOfTheGame = (id: string) => {
    const count = findFullFeature(id)?.count;
    return count?.kind === 'share' && count.total === 'game';
};
/* SUPPORT-49: a yes on a share of the game's own total carries it */
const answered = (id: string, state: FeatureValue) => ({
    ...entryIn(state),
    ...(state === 'yes' && isOfTheGame(id)
        ? { count: { have: 4, of: 4, from: "the game's own list" } }
        : {}),
});
const answers = (ids: readonly string[], state: FeatureValue) =>
    Object.fromEntries(ids.map(id => [id, answered(id, state)]));
const newOnes = (state: FeatureValue) => answers(NEW_IDS, state);
const SCORED_IDS = FULL_FEATURE_LIST.filter(f => f.count.kind !== 'app').map(f => f.id);

/* the sample record as JSON, its 66 in one state, with these changes over it */
const record = (
    state: FeatureValue,
    more: Record<string, unknown> = {},
    extra: Record<string, unknown> = {},
) =>
    JSON.stringify({
        ...sampleFile(),
        features: { ...featuresOf(allIn(state)).features, ...more },
        notInGameReasons: {},
        ...extra,
    });
const reason = 'the game has none';

describe('the full list', () => {
    it('SUPPORT-44: holds the 66 ids and 31 more, each once, in six parts', () => {
        expect(FULL_FEATURE_LIST).toHaveLength(97);
        expect(new Set(FULL_FEATURE_IDS).size).toBe(97);
        expect(FULL_FEATURE_IDS.filter(id => !isNew(id)).sort()).toEqual([...FEATURE_IDS].sort());
        expect(NEW_IDS).toHaveLength(31);
        const inPart = (g: string) => FULL_FEATURE_LIST.filter(f => f.group === g).length;
        expect(FULL_GROUPS.map(inPart)).toEqual([44, 11, 14, 3, 21, 4]);
    });

    it("SUPPORT-44: names each of the maintainer's own examples", () => {
        for (const id of [
            'look.logo',
            'map.overworld',
            'ref.controllerPicture',
            'ref.peoplePictures',
            'ref.bossPictures',
            'ref.enemyPictures',
        ])
            expect(FULL_FEATURE_IDS).toContain(id);
    });

    it('SUPPORT-44: each id starts with its part, and an old one stays in its part', () => {
        const old = new Map<string, string>(FEATURE_LIST.map(f => [f.id, f.group]));
        for (const f of FULL_FEATURE_LIST) {
            expect(f.id.split('.')[0]).toBe(f.group);
            expect(f.group, f.id).toBe(old.get(f.id) ?? f.group);
        }
    });

    it('SUPPORT-44: every sentence and every way of counting is in words for players', () => {
        for (const f of FULL_FEATURE_LIST) {
            const { kind: _kind, ...count } = f.count;
            const words = Object.values(count).filter(v => typeof v === 'string');
            for (const text of [f.label, f.says, f.notInGame ?? 'never', ...words]) {
                expect(text.trim().length, f.id).toBeGreaterThan(3);
                expect(playerTextProblem(text), `${f.id}: ${text}`).toBeUndefined();
            }
            expect(f.says, f.id).toMatch(/\.$/);
        }
    });

    it('SUPPORT-44: what the app gives is the same two in both lists', () => {
        const given = FEATURE_LIST.filter(f => 'appGives' in f).map(f => f.id);
        expect(FULL_FEATURE_LIST.filter(f => f.count.kind === 'app').map(f => f.id)).toEqual(given);
    });
});

describe('a record and the two lists', () => {
    it('SUPPORT-45: a record with none of the 31 is read as before', () => {
        const file = parseSupportFile(record('yes'));
        expect(file.featureList).toBeUndefined();
        expect(Object.keys(file.features).filter(isNew)).toEqual([]);
    });

    it('SUPPORT-45: a record may answer one of the 31, held to the same rules as any other', () => {
        const file = parseSupportFile(record('no', { 'look.logo': entryIn('yes') }));
        expect(file.features['look.logo']?.state).toBe('yes');
        expect(() => parseSupportFile(record('no', { 'look.logo': { state: 'yes' } }))).toThrow(
            /features\.look\.logo\.seen/,
        );
        expect(() => parseSupportFile(record('no', { 'look.logo': { state: 'partial' } }))).toThrow(
            /features\.look\.logo\.note/,
        );
        expect(() => parseSupportFile(record('no', { 'look.lego': entryIn('no') }))).toThrow(
            /features\.look\.lego: is not a feature of the list/,
        );
    });

    it('SUPPORT-45: featureList 2 asks for all 97 and names each one left out', () => {
        const whole = { ...newOnes('no') };
        const read = parseSupportFile(record('no', whole, { featureList: 2 }));
        expect(Object.keys(read.features).sort()).toEqual([...FULL_FEATURE_IDS].sort());
        const { 'map.overworld': _gone, ...rest } = whole;
        const fails = () => parseSupportFile(record('no', rest, { featureList: 2 }));
        expect(fails).toThrow(/features\.map\.overworld: is required/);
        expect(fails).not.toThrow(/look\.logo/);
        expect(() => parseSupportFile(record('no', {}, { featureList: 3 }))).toThrow(/featureList/);
    });

    it.each(['yes', 'partial', 'no'] as const)(
        'SUPPORT-46: the stars, the score and the README block are the same with the 31 marked %s',
        state => {
            const plain = parseSupportFile(record('partial'));
            const more = parseSupportFile(record('partial', newOnes(state), { featureList: 2 }));
            expect(supportStars(more)).toEqual(supportStars(plain));
            expect(supportScore(more)).toEqual(supportScore(plain));
            expect(renderGameSupportBlock(more)).toBe(renderGameSupportBlock(plain));
        },
    );

    it('SUPPORT-46: the full list has the same five weights, the look inside the Manual', () => {
        const percentOf = (more: Record<string, unknown>) =>
            fullListPercent(parseSupportFile(record('yes', more, { featureList: 2 })));
        const all = answers(SCORED_IDS, 'yes');
        expect(percentOf(all)).toBe(100);
        /* 21 of the Manual and 3 of the look share the 15 */
        expect(percentOf({ ...all, 'look.logo': entryIn('no') })).toBeCloseTo(100 - 15 / 24, 9);
        expect(percentOf({ ...all, 'ref.people': entryIn('no') })).toBeCloseTo(100 - 15 / 24, 9);
        /* 44 on the Map, two of them the app's, which earn nothing */
        expect(percentOf({ ...all, 'map.holds': entryIn('partial') })).toBeCloseTo(
            100 - 50 / 42 / 2,
            9,
        );
    });

    it('SUPPORT-46: on the full list an id with no answer is a no', () => {
        expect(fullListPercent(parseSupportFile(record('yes')))).toBeCloseTo(
            fullListPercent(parseSupportFile(record('yes', newOnes('no')))),
            9,
        );
        expect(fullListPercent(parseSupportFile(record('no')))).toBe(0);
    });
});

describe('not in this game', () => {
    const na = (ids: string[], list?: 2) =>
        parseSupportFile(
            record(
                'no',
                {
                    ...(list ? newOnes('no') : {}),
                    ...Object.fromEntries(ids.map(id => [id, entryIn('na')])),
                },
                {
                    ...(list ? { featureList: list } : {}),
                    notInGameReasons: Object.fromEntries(ids.map(id => [id, reason])),
                },
            ),
        );

    it.each(['missions.rewards', 'missions.progress'])(
        'SUPPORT-47: %s is na only when the game has no side quests',
        id => {
            expect(() => na([id])).toThrow(
                new RegExp(`features.${id}: is part of missions.side, so it is "na" only when`),
            );
            expect(na([id, 'missions.side']).features[id]?.state).toBe('na');
        },
    );

    it('SUPPORT-47: featureList 2 refuses a na the list says no game can have', () => {
        expect(() => na(['look.logo'], 2)).toThrow(/features\.look\.logo: is never "na"/);
        expect(na(['ref.bosses'], 2).features['ref.bosses']?.state).toBe('na');
        /* a record on the old list keeps the marks it has */
        expect(na(['map.render']).features['map.render']?.state).toBe('na');
    });

    it('SUPPORT-47: a game with no Map at all may mark all of it na, and none of it by halves', () => {
        const map = FULL_FEATURE_LIST.filter(f => f.group === 'map' && f.count.kind !== 'app').map(
            f => f.id,
        );
        expect(na(map, 2).features['map.outline']?.state).toBe('na');
        expect(() => na(map.slice(1), 2)).toThrow(/features\.map\.outline: is never "na"/);
        expect(() => na([...map, 'look.logo'], 2)).toThrow(/features\.look\.logo: is never "na"/);
    });

    it('SUPPORT-47: a feature that is part of another names one of the list', () => {
        const parts = FULL_FEATURE_LIST.flatMap(f => ('comesWith' in f ? [f.comesWith] : []));
        expect(parts).toEqual(['missions.side', 'missions.side']);
        for (const id of parts) expect(FULL_FEATURE_IDS).toContain(id);
    });
});
