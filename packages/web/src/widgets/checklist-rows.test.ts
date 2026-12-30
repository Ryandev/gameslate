import type {
    CollectibleEntry,
    GameManifest,
    CollectibleStatus,
    SpoilerLevel,
    SpoilerView,
} from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import {
    checklistRows,
    checklistRowsShown,
    entryHasPlace,
    entryPlaceName,
    groupRows,
    splitUnseen,
} from './checklist-rows.js';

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

/* ITEMS-74 (#256): what a namesSafe set's rows hold to, at every level */
describe('checklistRows namesSafe: the row, the place and the level (ITEMS-64, ITEMS-74)', () => {
    const manifest = {
        locations: { corneria: { name: 'Corneria' }, venom: { name: 'Venom' } },
    } as unknown as GameManifest;
    const entries: CollectibleEntry[] = [
        { id: 'a', name: 'Corneria', collectedBy: { flag: 'a' } },
        { id: 'b', name: 'Meteo', locationName: 'Venom', collectedBy: { flag: 'b' } },
        { id: 'c', name: 'Titania', collectedBy: { flag: 'c' }, revealWhen: { flag: 'never' } },
    ];
    const rows = (level: SpoilerLevel, namesSafe: boolean | undefined, flags = {}) =>
        checklistRows({
            scope: scopeAt(level, { manifest, visited: [] }),
            setId: 'planets',
            namesSafe,
            entries,
            state: state({ flags: { a: false, b: false, c: false, never: false, ...flags } }),
            placeName: e => e.locationName ?? e.name,
        });
    const views = (...a: Parameters<typeof rows>) => rows(...a).map(r => r.view);

    it('shows a row named for a place not visited, which it masks without namesSafe', () => {
        expect(views('left', undefined)).toEqual(['masked', 'masked', 'masked']);
        expect(views('left', true)).toEqual(['shown', 'masked', 'shown']);
    });
    it('keeps a row back under a different unvisited place heading its group', () => {
        expect(views('found', true)).toEqual(['shown', 'withheld', 'shown']);
    });
    it.each<SpoilerLevel>(['left', 'found'])(
        'ignores a row’s own revealWhen, at level %s',
        level => {
            expect(rows(level, true)[2]?.view).toBe('shown');
            expect(rows(level, undefined)[2]?.view).not.toBe('shown');
        },
    );
    it('names the rows found and not, one found among several', () => {
        expect(views('left', true, { b: true })).toEqual(['shown', 'shown', 'shown']);
    });
    it('leaves each row’s status, so the progress count, as it is without namesSafe', () => {
        const flags = { a: true };
        expect(rows('left', true, flags).map(r => r.status)).toEqual(
            rows('left', undefined, flags).map(r => r.status),
        );
        expect(rows('left', true, flags).map(r => r.status)).toEqual([
            'collected',
            'missing',
            'missing',
        ]);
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

/* ITEMS-82, ITEMS-83, ITEMS-84, SPOILERS-50, SPOILERS-52 (#655 item 1): which "?" rows can say
 * their place */
describe('a "?" row and its place (ITEMS-82, ITEMS-83, SPOILERS-50, SPOILERS-52)', () => {
    const manifest = {
        locations: { fire: { name: 'Fire Temple' }, ice: { name: 'Ice Cavern' } },
    } as unknown as GameManifest;
    const entries: CollectibleEntry[] = [
        { id: 'k1', name: 'Key 1', locationName: 'Fire Temple', collectedBy: { flag: 'k1' } },
        { id: 'k2', name: 'Key 2', locationName: 'Fire Temple', collectedBy: { flag: 'k2' } },
        { id: 'i1', name: 'Ice Key', locationName: 'Ice Cavern', collectedBy: { flag: 'i1' } },
        { id: 'n1', name: 'Loose', collectedBy: { flag: 'n1' } },
        { id: 'same', name: 'Fire Temple', collectedBy: { flag: 'same' } },
    ];
    const rows = (level: SpoilerLevel) =>
        checklistRows({
            scope: scopeAt(level, { manifest, visited: ['fire'] }),
            setId: 'keys',
            entries,
            state: state({ flags: { k1: true, k2: false, i1: false, n1: false, same: false } }),
            placeName: entryPlaceName(null),
        });
    const masked = (level: SpoilerLevel) => rows(level).filter(r => r.view === 'masked');
    const ids = (list: readonly { entry: CollectibleEntry }[]) => list.map(r => r.entry.id);

    it('ITEMS-82: a "?" row in a visited place is placed under it', () => {
        expect(ids(splitUnseen(masked('left'), false).placed)).toEqual(['k2']);
    });
    it('ITEMS-83, SPOILERS-52: a row in an unvisited place, with no place, or named as its place, stays in the bottom block', () => {
        expect(ids(splitUnseen(masked('left'), false).rest)).toEqual(['i1', 'n1', 'same']);
    });
    it('SPOILERS-50: at level 1 nothing is masked, so nothing is placed; at level 3 every row is named', () => {
        expect(ids(masked('found'))).toEqual([]);
        expect(ids(masked('all'))).toEqual([]);
    });
    it('ITEMS-84: a set that lists only what is left places nothing: it stays a count', () => {
        const split = splitUnseen(masked('left'), true);
        expect(split.placed).toEqual([]);
        expect(split.rest).toHaveLength(masked('left').length);
    });
});

/* ITEMS-101 (#1115): rows with no place stand together, with no heading of their own */
describe('entryHasPlace and groupRows (ITEMS-101)', () => {
    const manifest = {
        locations: { corneria: { name: 'Corneria' }, venom: { name: 'Venom' } },
    } as unknown as GameManifest;
    const entry = (e: CollectibleEntry): CollectibleEntry => e;
    it.each([
        ['a registry place by locationId', { id: 'a', name: 'Gem', locationId: 'venom' }, true],
        ['a locationName', { id: 'a', name: 'Gem', locationName: 'Lake' }, true],
        ['a row named for a registry place (a planet)', { id: 'a', name: 'Corneria' }, true],
        ['nothing: a plain name no place has', { id: 'a', name: 'Gem' }, false],
        ['a locationId the registry lacks', { id: 'a', name: 'Gem', locationId: 'x' }, false],
    ])('says whether %s is a place', (_, e, expected) => {
        expect(entryHasPlace(manifest)(entry(e))).toBe(expected);
    });
    it('knows no registry place without a manifest', () => {
        expect(entryHasPlace(null)(entry({ id: 'a', name: 'Corneria' }))).toBe(false);
    });

    const rows = (...names: [string, string | undefined][]) =>
        names.map(([name, place]) => ({
            entry: entry({ id: name, name, ...(place ? { locationName: place } : {}) }),
        }));
    const group = (list: ReturnType<typeof rows>, here?: string) =>
        groupRows(
            list,
            e => e.locationName ?? e.name,
            here,
            e => e.locationName !== undefined,
        );
    const ids = (list: { entry: { id: string } }[]) => list.map(r => r.entry.id);

    it('puts every row of a list with no place together, with no heading', () => {
        const { groups, placeless } = group(rows(['A', undefined], ['B', undefined]));
        expect(groups).toEqual([]);
        expect(ids(placeless)).toEqual(['A', 'B']);
    });
    it('keeps the placed rows under their headings and the placeless ones apart, in order', () => {
        const { groups, placeless } = group(
            rows(['A', undefined], ['B', 'Lake'], ['C', undefined], ['D', 'Hill'], ['E', 'Lake']),
            'Hill',
        );
        expect(groups.map(([g, l]) => [g, ids(l)])).toEqual([
            ['Hill', ['D']],
            ['Lake', ['B', 'E']],
        ]);
        expect(ids(placeless)).toEqual(['A', 'C']);
    });
    it('gives a row named for its own place the heading it has today', () => {
        const { groups, placeless } = groupRows(
            rows(['Corneria', undefined]),
            e => e.name,
            undefined,
            () => true,
        );
        expect(groups.map(([g]) => g)).toEqual(['Corneria']);
        expect(placeless).toEqual([]);
    });
});
