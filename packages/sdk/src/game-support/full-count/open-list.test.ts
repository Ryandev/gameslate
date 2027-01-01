import { describe, expect, it } from 'vitest';
import { FULL_FEATURE_LIST } from '../full-list/full-list.js';
import type { Features } from '../support-features-schema.js';
import { leftOutLines } from './open-list.js';
import { openFeatures, openListLines } from './open-list-schema.js';

/* What a game doesn't have yet, by name (SUPPORT-52). */

const NAMES = Array.from({ length: 12 }, (_, i) => `Boss ${i + 1}`);
const line = (features: Features, found = {}, isWhole = false) =>
    openListLines('Sample', openFeatures({ features }, found), { isWhole }).join('\n');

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
