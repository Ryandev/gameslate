import { describe, expect, it } from 'vitest';
import { FEATURE_IDS, FEATURE_LIST, type FeatureValue } from '../support-features.js';
import { parseSupportFile, supportScore } from '../support-file.js';
import { renderGameSupportBlock } from '../support-render.js';
import { supportStars } from '../support-stars.js';
import { playerTextProblem } from '../support-text.js';
import { allIn, featuresOf, sampleFile } from '../testing/sample-file.js';
import { findFullFeature, FULL_FEATURE_IDS, FULL_FEATURE_LIST, FULL_GROUPS } from './full-list.js';
import { fullListPercent } from './full-score.js';
import type { FullFeatureDef } from './feature-def.js';
import { NOT_IN_GAME, type NotInGameReason } from './not-in-game.js';

const isNew = (id: string) => !FEATURE_IDS.includes(id);
const NEW_IDS = FULL_FEATURE_IDS.filter(isNew);

const entryIn = (state: FeatureValue) => ({
    state,
    ...(state === 'partial' ? { note: 'Not everywhere' } : {}),
    ...(state === 'yes' ? { seen: 'a run of the game' } : {}),
});
/* SUPPORT-49: a yes or a partial on a share carries its count */
const answered = (id: string, state: FeatureValue) => {
    const count = findFullFeature(id)?.count;
    const isCounted = count?.kind === 'share' && (state === 'yes' || state === 'partial');
    const from = count?.kind === 'share' && count.total === 'game' ? { from: 'the credits' } : {};
    return { ...entryIn(state), ...(isCounted ? { count: { have: 4, of: 4, ...from } } : {}) };
};
const answers = (ids: readonly string[], state: FeatureValue) =>
    Object.fromEntries(ids.map(id => [id, answered(id, state)]));
const newOnes = (state: FeatureValue) => answers(NEW_IDS, state);
/* the 66 as a record on the full list answers them, but for the app's own */
const oldOnes = (state: FeatureValue) =>
    answers(
        FEATURE_LIST.filter(f => !('appGives' in f)).map(f => f.id),
        state,
    );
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
            const reasons = f.notInGame.map(key => NOT_IN_GAME[key].says);
            for (const text of [f.label, f.says, ...reasons, ...words]) {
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
            const more = parseSupportFile(
                record('partial', { ...oldOnes('partial'), ...newOnes(state) }, { featureList: 2 }),
            );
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
        expect(percentOf({ ...all, 'map.holds': answered('map.holds', 'partial') })).toBeCloseTo(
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

const FEATURES: readonly FullFeatureDef[] = FULL_FEATURE_LIST;
const idsFor = (key: NotInGameReason) =>
    FEATURES.filter(f => f.notInGame.includes(key)).map(f => f.id);

describe('not in this game', () => {
    interface Claim {
        /** 'no' for every other feature, or another answer by id */
        answers?: Record<string, unknown>;
        list?: 2;
        proof?: boolean;
    }
    const look = {
        kind: 'look',
        date: '2026-12-20',
        on: { point: 'the first town', device: 'a phone' },
        by: 'a tester',
        pluginVersion: '1.0.0',
    };
    const na = (
        ids: readonly string[],
        why: string,
        { answers: more = {}, list, proof }: Claim = {},
    ) =>
        parseSupportFile(
            record(
                'no',
                {
                    ...(list ? newOnes('no') : {}),
                    ...more,
                    ...Object.fromEntries(
                        ids.map(id => [id, { state: 'na', ...(proof ? { proof: look } : {}) }]),
                    ),
                },
                {
                    ...(list ? { featureList: list } : {}),
                    notInGameReasons: Object.fromEntries(ids.map(id => [id, why])),
                },
            ),
        );
    /* every feature a reason fits, marked `na` for it on the full list */
    const naFor = (key: NotInGameReason, claim: Claim = {}) =>
        na(idsFor(key), NOT_IN_GAME[key].says, { list: 2, ...claim });

    it.each(['missions.rewards', 'missions.progress'])(
        'SUPPORT-47: %s is na only when the game has no side quests',
        id => {
            const why = NOT_IN_GAME.noSideQuests.says;
            expect(() => na([id], why)).toThrow(
                new RegExp(`features.${id}: is part of missions.side, so it is "na" only when`),
            );
            const both = na([id, 'missions.side'], why);
            expect(both.features[id]?.state).toBe('na');
        },
    );

    it('SUPPORT-47: featureList 2 refuses a na the list says no game can have', () => {
        const none = 'The game has no bosses';
        expect(() => na(['look.logo'], none, { list: 2 })).toThrow(
            /features\.look\.logo: is never "na"/,
        );
        expect(naFor('noBosses').features['ref.bosses']?.state).toBe('na');
        /* a record on the old list keeps the marks it has, and its own words for them */
        expect(na(['map.render'], 'a flat board').features['map.render']?.state).toBe('na');
    });

    it('SUPPORT-66: floors drawn apart do not make "not in this game" for the floors shown faintly', () => {
        const apart = "No place's floors lie over each other";
        const id = 'map.floorsBelow';
        const says = NOT_IN_GAME.floorsApart.says;
        expect(says).toMatch(/in the game/);
        expect(says).toMatch(/drawn apart on sheets of their own do not count/);
        expect(says).toMatch(/a no\b/);
        /* the words before the rule was said are no reason any more */
        expect(() => na([id], apart, { list: 2 })).toThrow(
            /notInGameReasons\.map\.floorsBelow: is na/,
        );
        expect(na([id], says, { list: 2 }).features[id]?.state).toBe('na');
    });

    it('SUPPORT-47: a reason is one of the fixed list, and one that fits the feature', () => {
        const bosses = idsFor('noBosses');
        const fits = /notInGameReasons\.ref\.bosses: is na: .* "The game has no bosses"/;
        expect(() => na(bosses, 'not done yet', { list: 2 })).toThrow(fits);
        expect(() => na(bosses, 'the game has no bosses', { list: 2 })).toThrow(fits);
        expect(() => na(bosses, 'The game has no story', { list: 2 })).toThrow(fits);
        /* in an older record too, for an id the 66 lack */
        expect(() => na(['ref.bosses'], 'not done yet')).toThrow(fits);
        expect(() => na(['map.tilt3d'], 'drawn flat')).not.toThrow();
    });

    it.each<[NotInGameReason, string, readonly string[]]>([
        [
            'noEnemies',
            'map.enemies',
            ['map.enemyPictures', 'map.enemyTips', 'map.enemyHealthBars', 'ref.enemyPictures'],
        ],
        ['noBosses', 'map.bosses', ['map.bossPictures', 'map.bossTips', 'ref.bossPictures']],
        ['nobodyToMeet', 'map.people', ['map.peoplePictures']],
        ['noCharacters', 'ref.people', ['ref.peoplePictures']],
        ['nothingToPickUp', 'map.items', ['map.itemPictures']],
        ['carryNothing', 'items.carried', ['items.gamePictures']],
    ])('SUPPORT-47: pictures and tips go with their whole: %s', (key, whole, parts) => {
        const all = idsFor(key);
        for (const id of [whole, ...parts]) expect(all).toContain(id);
        expect(naFor(key).features[parts[0] ?? '']?.state).toBe('na');
        /* the seven picture marks that turned 93% into 100%: the whole is there, its pictures "aren't" */
        for (const state of ['yes', 'no'] as const) {
            const without = all.filter(id => id !== whole);
            const claim = { list: 2, answers: { [whole]: answered(whole, state) } } as const;
            expect(() => na(without, NOT_IN_GAME[key].says, claim)).toThrow(
                `features.${parts[0]}: is "na" for "${NOT_IN_GAME[key].says}", but ${whole} is "${state}"`,
            );
        }
    });

    it('SUPPORT-47: "no picture of any" is a reason of its own, and needs a proof', () => {
        const people = ['ref.peoplePictures'];
        const words = NOT_IN_GAME.noPicture.says;
        const answers = { 'ref.people': answered('ref.people', 'yes') };
        expect(() => na(people, words, { list: 2, answers })).toThrow(
            /features\.ref\.peoplePictures\.proof: .* needs a proof/,
        );
        expect(
            na(people, words, { list: 2, answers, proof: true }).features['ref.peoplePictures'],
        ).toMatchObject({ state: 'na' });
        /* an enemy on the screen has a picture: that one never takes it */
        expect(idsFor('noPicture')).toEqual([
            'map.peoplePictures',
            'map.itemPictures',
            'items.gamePictures',
            'ref.peoplePictures',
        ]);
    });

    it("SUPPORT-47: fights by chance take the Map's enemies alone, all of them, with a proof", () => {
        const key = 'fightsByChance';
        const ids = idsFor(key);
        expect(ids).toEqual([
            'map.enemies',
            'map.enemyPictures',
            'map.enemyHealthBars',
            'map.enemyTips',
        ]);
        /* the Manual still lists them */
        const answers = { 'ref.enemies': answered('ref.enemies', 'yes') };
        expect(naFor(key, { answers, proof: true }).features['map.enemies']?.state).toBe('na');
        expect(() => naFor(key, { answers })).toThrow(/map\.enemies\.proof: .* needs a proof/);
        /* some walk about: that is a part of the whole, never "not in this game" */
        const some = { 'map.enemies': answered('map.enemies', 'partial') };
        expect(() =>
            na(ids.slice(1), NOT_IN_GAME[key].says, { list: 2, answers: some, proof: true }),
        ).toThrow('but map.enemies is "partial"');
    });

    it('SUPPORT-47: every reason fits some feature, and is told once', () => {
        const words = Object.values(NOT_IN_GAME).map(r => r.says);
        expect(new Set(words).size).toBe(words.length);
        const used = new Set(FEATURES.flatMap(f => f.notInGame));
        expect(Object.keys(NOT_IN_GAME).filter(key => ![...used, 'noMap'].includes(key))).toEqual(
            [],
        );
    });

    it('SUPPORT-47: a game with no Map at all may mark all of it na, and none of it by halves', () => {
        const map = FULL_FEATURE_LIST.filter(f => f.group === 'map' && f.count.kind !== 'app').map(
            f => f.id,
        );
        const why = NOT_IN_GAME.noMap.says;
        expect(na(map, why, { list: 2 }).features['map.outline']?.state).toBe('na');
        expect(() => na(map, 'not done yet', { list: 2 })).toThrow(why);
        expect(() => na(map.slice(1), why, { list: 2 })).toThrow(
            /features\.map\.outline: is never "na"/,
        );
        expect(() => na([...map, 'look.logo'], why, { list: 2 })).toThrow(
            /features\.look\.logo: is never "na"/,
        );
    });

    it('SUPPORT-47: a feature that is part of another names one of the list', () => {
        const parts = FULL_FEATURE_LIST.flatMap(f => ('comesWith' in f ? [f.comesWith] : []));
        expect(parts).toEqual(['missions.side', 'missions.side']);
        for (const id of parts) expect(FULL_FEATURE_IDS).toContain(id);
    });
});
