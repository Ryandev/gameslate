import type { CollectibleStatus } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { checklistRowsShown } from './checklist-rows.js';

const ROWS: Array<{ id: string; status: CollectibleStatus }> = [
    { id: 'got', status: 'collected' },
    { id: 'gone', status: 'missing' },
    { id: 'gone2', status: 'missing' },
    { id: 'unknown', status: 'untracked' },
];

describe('checklistRowsShown', () => {
    it.each<
        [string, { showAll: boolean; hideNotFound: boolean; hideFound: boolean }, string[], number]
    >([
        [
            'no option, the Missing filter',
            { showAll: false, hideNotFound: false, hideFound: false },
            ['gone', 'gone2', 'unknown'],
            0,
        ],
        [
            'no option, the All filter',
            { showAll: true, hideNotFound: false, hideFound: false },
            ['got', 'gone', 'gone2', 'unknown'],
            0,
        ],
        /* ITEMS-21: the not found are counted, not named; the found stay whatever the filter */
        [
            'ITEMS-21: hide not found, filter on Missing',
            { showAll: false, hideNotFound: true, hideFound: false },
            ['got', 'unknown'],
            2,
        ],
        [
            'ITEMS-21: hide not found, filter on All',
            { showAll: true, hideNotFound: true, hideFound: false },
            ['got', 'unknown'],
            2,
        ],
        [
            'ITEMS-21, ITEMS-22: both, filter on Missing',
            { showAll: false, hideNotFound: true, hideFound: true },
            ['unknown'],
            2,
        ],
        [
            'ITEMS-22: hide found, filter on Missing',
            { showAll: false, hideNotFound: false, hideFound: true },
            ['gone', 'gone2', 'unknown'],
            0,
        ],
        /* ITEMS-22: the found leave, even with the filter on All */
        [
            'ITEMS-22: hide found, filter on All',
            { showAll: true, hideNotFound: false, hideFound: true },
            ['gone', 'gone2', 'unknown'],
            0,
        ],
        [
            "ITEMS-21, ITEMS-22: both: only what isn't read",
            { showAll: true, hideNotFound: true, hideFound: true },
            ['unknown'],
            2,
        ],
    ])('%s', (_name, filter, shown, notFoundHidden) => {
        const r = checklistRowsShown(ROWS, filter);
        expect(r.shown.map(row => row.id)).toEqual(shown);
        expect(r.notFoundHidden).toBe(notFoundHidden);
    });
});
