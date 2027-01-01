import { describe, expect, it } from 'vitest';
import { FULL_FEATURE_LIST } from '../full-list/full-list.js';
import type { Features } from '../support-features-schema.js';
import { leftOutLines, openFeatures, openList, openListLines, yesWithGaps } from './open-list.js';

/* What a game doesn't have yet, by name (SUPPORT-52). */

const NAMES = Array.from({ length: 12 }, (_, i) => `Boss ${i + 1}`);
const line = (features: Features, found = {}, isWhole = false) =>
    openListLines('Sample', openList({ features }, found), { isWhole }).join('\n');

describe('the open list', () => {
    it('SUPPORT-52: leaves out what is done, what is not in the game and what the app gives', () => {
        const features: Features = {
            'look.logo': { state: 'yes', seen: 'a run' },
            'map.partners': { state: 'na' },
            'map.people': { state: 'partial', note: 'Only in towns' },
        };
        const open = openFeatures({ features });
        const ids = open.map(o => o.def.id);
        const app = FULL_FEATURE_LIST.filter(f => f.count.kind === 'app').map(f => f.id);
        for (const id of ['look.logo', 'map.partners', ...app]) expect(ids).not.toContain(id);
        expect(open.find(o => o.def.id === 'map.people')).toMatchObject({ state: 'partial' });
        expect(open.find(o => o.def.id === 'look.tabIcons')?.state).toBe('not answered');
        expect(line(features)).toContain('Only in towns');
    });

    it('SUPPORT-52: what a game leaves out on purpose is printed with why', () => {
        const chosen: Features = { 'map.enemyPictures': { state: 'no', note: 'Plain on purpose' } };
        expect(line(chosen)).toMatch(/\(map\.enemyPictures\): no\n.*\n\s+Plain on purpose/);
    });

    it('SUPPORT-52: names what is missing, the first ten or all of them', () => {
        const found = { 'ref.bossPictures': { have: 3, listed: 15, missing: NAMES } };
        const short = line({}, found);
        expect(short).toContain("Mabel has 3, the game's total isn't known");
        expect(short).toContain('Boss 10; and 2 more');
        expect(short).toContain('can be answered "partial"');
        expect(line({}, found, true)).toContain('Boss 11; Boss 12');
    });

    it('SUPPORT-52: tells how many a count leaves out', () => {
        const coins = { have: 1, listed: 4, missing: ['A', 'B', 'C'], leftOut: 7 };
        expect(line({}, { 'missions.collectiblesOnMap': coins })).toContain(
            'left out: 7 rows that say no place',
        );
    });

    it('SUPPORT-52: what a count leaves out is told of a feature that is done too', () => {
        const id = 'missions.collectiblesOnMap';
        const coins = { [id]: { have: 4, listed: 4, missing: [], leftOut: 7 } };
        const done: Features = { [id]: { state: 'yes', seen: 'a run' } };
        expect(leftOutLines({ features: done }, coins)).toEqual([
            `${id} (yes) leaves out 7 rows that say no place`,
        ]);
        expect(leftOutLines({ features: done }, {})).toEqual([]);
    });

    it('SUPPORT-52: a gap that is part of another says so', () => {
        const none: Features = { 'missions.side': { state: 'no' } };
        expect(line(none)).toContain('comes with the first of Side missions');
        expect(line({ 'missions.side': { state: 'yes', seen: 'a run' } })).not.toContain(
            'first of',
        );
    });

    it('SUPPORT-52: what is there or not says what it can be answered, with no number', () => {
        const at = line({}, { 'look.logo': { have: 1, listed: 1, missing: [] } });
        expect(at).toMatch(/\(look\.logo\): not answered\n.*\n\s+can be answered "yes"/);
    });
});

const ENEMIES = 'ref.enemyPictures';
const yes = (count?: Features[string]['count']): Features => ({
    [ENEMIES]: { state: 'yes', seen: 'a run', ...(count ? { count } : {}) },
});
/* the second part alone, from its heading on */
const yesPart = (...args: Parameters<typeof line>) =>
    line(...args).split('\nYes, with something missing')[1] ?? 'no second part';

describe('what a yes still lacks', () => {
    const five = ['Nest', 'B', 'C', 'D', 'E'];
    const found = { [ENEMIES]: { have: 67, listed: 72, missing: five } };

    it("SUPPORT-55: names a yes's missing ones from the code's count, over the record's", () => {
        const old = { have: 66, of: 72, missing: ['Old', 'B', 'C', 'D', 'E', 'F'] };
        for (const features of [yes(), yes(old)]) {
            const part = yesPart(features, found);
            expect(part).toContain(`(${ENEMIES}): yes, 67 of 72\n`);
            expect(part).toContain('missing: Nest; B; C; D; E');
            expect(part).not.toMatch(/Old|; F/);
        }
    });

    it("SUPPORT-55: takes the record's count where the code has none", () => {
        const told = { have: 4, of: 5, missing: ['Imp'] };
        expect(yesPart(yes(told))).toMatch(/: yes, 4 of 5\n.*\n\s+missing: Imp/);
    });

    it('SUPPORT-55: names from the record what the game has and Mabel does not list', () => {
        const id = 'ref.enemies';
        const count = { have: 9, of: 10, from: 'the game', missing: ['Imp'] };
        const all = { [id]: { have: 9, listed: 9, missing: [] } };
        const part = yesPart({ [id]: { state: 'yes', seen: 'a run', count } }, all);
        expect(part).toContain('yes, 9 of 10');
        expect(part).toContain('missing: Imp');
    });

    it('SUPPORT-55: says how many are missing beyond the named ones', () => {
        const count = { have: 90, of: 110, missing: NAMES.slice(0, 11) };
        expect(yesPart(yes(count))).toContain(
            'Boss 10; and 1 more (--all names them); and 9 more that nothing names',
        );
        expect(yesPart(yes(count), {}, true)).toContain('Boss 11; and 9 more that nothing names');
        expect(yesPart(yes({ have: 9, of: 10 }))).toContain('missing: 1 more that nothing names');
    });

    it('SUPPORT-55: a yes that nothing counts has a part of its own, one line each, and says what would count it', () => {
        const at = (features: Features, counts = {}) =>
            line(features, counts).split('\nYes, with no count')[1] ?? 'no such part';
        expect(yesPart(yes())).toBe('no second part');
        expect(at(yes())).toContain('nothing says how many of how many');
        expect(at(yes())).toMatch(/\(ref\.enemyPictures\): --maps counts it from the built maps$/);
        expect(at({ 'map.exits': { state: 'yes', seen: 'a run' } })).toMatch(
            /\(map\.exits\): .*find the game's own total$/,
        );
        expect(at(yes(), found)).toBe('no such part');
    });

    it("SUPPORT-55: a yes is there while the game's total isn't known", () => {
        const features: Features = { 'ref.enemies': { state: 'yes', seen: 'a run' } };
        const part = yesPart(features, { 'ref.enemies': { have: 9, listed: 9, missing: [] } });
        expect(part).toContain("yes, Mabel has 9, the game's total isn't known");
    });

    it('SUPPORT-55: leaves out a yes with all of it, one that is no share, and every other mark', () => {
        expect(yesWithGaps({ features: yes({ have: 5, of: 5 }) })).toEqual([]);
        const all = { [ENEMIES]: { have: 72, listed: 72, missing: [] } };
        expect(yesPart(yes(), all)).toBe('no second part');
        const others: Features = {
            'look.logo': { state: 'yes', seen: 'a run' },
            'map.people': { state: 'partial', note: 'Only in towns' },
            'map.partners': { state: 'na' },
        };
        expect(yesWithGaps({ features: others })).toEqual([]);
    });

    it('SUPPORT-55: the first line counts both parts, and each part says what it means', () => {
        const open = openFeatures({ features: yes() }, found).length;
        const text = line(yes(), found);
        expect(text.split('\n')[0]).toBe(
            `Sample: ${open} of 97 features are open, 1 more is yes with something missing, 0 more are yes with no count`,
        );
        expect(text).toContain('Open: a player gets none of it');
        expect(text).toContain('a "yes" needs only 80%');
        const both = line({ ...yes(), 'map.exits': { state: 'yes', seen: 'a run' } }, found);
        expect(both).toMatch(
            /^.*, 1 more is yes with something missing, 1 more is yes with no count\n/,
        );
        expect(line({})).toContain('open, 0 more are yes with something missing, 0 more');
    });
});
