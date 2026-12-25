import type {
    CollectibleEntry,
    CollectibleStatus,
    SpoilerLevel,
    SpoilerView,
} from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import { checklistRows, checklistRowsShown } from './checklist-rows.js';

/* ITEMS-64 (#256): a set whose names are safe names every row at the default level */
describe('checklistRows namesSafe (ITEMS-64)', () => {
    const entries: CollectibleEntry[] = [
        { id: 'a', name: 'Mushroom Cup', collectedBy: { flag: 'a' } },
        { id: 'b', name: 'Flower Cup', collectedBy: { flag: 'b' } },
    ];
    const views = (namesSafe: boolean | undefined) =>
        checklistRows({
            scope: scopeAt('left'),
            setId: 'cups',
            namesSafe,
            entries,
            state: state({ flags: { a: true, b: false } }),
            placeName: e => e.name,
        }).map(r => r.view);
    it('draws a row not found by name, where it is a "?" without it', () => {
        expect(views(undefined)).toEqual(['shown', 'masked']);
        expect(views(true)).toEqual(['shown', 'shown']);
    });
});

/* each row's view as the level would draw it: a found row is always drawn; a row not found is
 * drawn at level 3, a "?" at level 2 and kept back at level 1; one not read is drawn */
const at = (level: SpoilerLevel) => {
    const view = (status: CollectibleStatus): SpoilerView => {
        if (status !== 'missing' || level === 'all') return 'shown';
        return level === 'left' ? 'masked' : 'withheld';
    };
    return [
        { id: 'got', status: 'collected' as const },
        { id: 'gone', status: 'missing' as const },
        { id: 'gone2', status: 'missing' as const },
        { id: 'unknown', status: 'untracked' as const },
    ].map(r => ({ ...r, view: view(r.status) }));
};

describe('checklistRowsShown', () => {
    it.each<
        [string, SpoilerLevel, { showAll: boolean; hideFound: boolean }, string[], string[], number]
    >([
        [
            'level 3, the Missing filter',
            'all',
            { showAll: false, hideFound: false },
            ['gone', 'gone2', 'unknown'],
            [],
            0,
        ],
        [
            'level 3, the All filter',
            'all',
            { showAll: true, hideFound: false },
            ['got', 'gone', 'gone2', 'unknown'],
            [],
            0,
        ],
        /* SPOILERS-09: level 1 names the found and counts the rest; the sheet's filter is ignored */
        [
            'SPOILERS-09: level 1, filter on Missing',
            'found',
            { showAll: false, hideFound: false },
            ['got', 'unknown'],
            [],
            2,
        ],
        [
            'SPOILERS-09: level 1, filter on All',
            'found',
            { showAll: true, hideFound: false },
            ['got', 'unknown'],
            [],
            2,
        ],
        /* SPOILERS-09: level 2 draws a "?" row for each not found */
        [
            'SPOILERS-09: level 2',
            'left',
            { showAll: false, hideFound: false },
            ['got', 'unknown'],
            ['gone', 'gone2'],
            0,
        ],
        [
            'SPOILERS-09, ITEMS-22: level 1 and hide found',
            'found',
            { showAll: false, hideFound: true },
            ['unknown'],
            [],
            2,
        ],
        [
            'ITEMS-22: hide found, filter on Missing',
            'all',
            { showAll: false, hideFound: true },
            ['gone', 'gone2', 'unknown'],
            [],
            0,
        ],
        /* ITEMS-22: the found leave, even with the filter on All */
        [
            'ITEMS-22: hide found, filter on All',
            'all',
            { showAll: true, hideFound: true },
            ['gone', 'gone2', 'unknown'],
            [],
            0,
        ],
    ])('%s', (...row) => {
        const [, level, filter, shown, unseen, notFoundHidden] = row;
        const r = checklistRowsShown(at(level), { ...filter, level });
        expect(r.shown.map(row => row.id)).toEqual(shown);
        expect(r.unseen.map(row => row.id)).toEqual(unseen);
        expect(r.notFoundHidden).toBe(notFoundHidden);
    });
});

/* regression: a gated row whose state isn't read, kept back at level 1, said "More not found yet" */
it('SPOILERS-22: a kept-back row not read is never counted as not found', () => {
    const rows = [
        { id: 'got', status: 'collected' as const, view: 'shown' as const },
        { id: 'gated', status: 'untracked' as const, view: 'withheld' as const },
    ];
    const filter = { showAll: false, hideFound: false, level: 'found' as const };
    expect(checklistRowsShown(rows, filter).notFoundHidden).toBe(0);
    const missing = { id: 'gone', status: 'missing' as const, view: 'withheld' as const };
    expect(checklistRowsShown([...rows, missing], filter).notFoundHidden).toBe(1);
});
