import { describe, expect, it } from 'vitest';
import type { CollectibleEntry, PackData, SpoilerLevel } from '@mabelguide/sdk';
import { cellFocusHere, cellListsOf, cellsLeftOn, showCellsOnMap } from './map-cell-lists.js';
import { packData, state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';
import type { CollectibleLoad } from '../widgets/useCollectibleEntries.js';

const pack = (): PackData => {
    const p = packData();
    return {
        ...p,
        catalogue: {
            ...p.catalogue,
            collectibles: [
                {
                    id: 'jars',
                    title: 'Jars',
                    noun: 'jar',
                    localSource: { file: 'j.json', key: 'j' },
                },
                {
                    id: 'rooms',
                    title: 'Rooms',
                    noun: 'room',
                    localSource: { file: 'r.json', key: 'r' },
                },
            ],
        },
    };
};
const ROOMS: CollectibleEntry[] = [
    {
        id: 'a',
        name: 'A',
        locationName: 'Keep',
        collectedBy: { flag: 'a' },
        revealWhen: { flag: 'keep' },
        mapCell: 'n1_1',
    },
    {
        id: 'b',
        name: 'B',
        locationName: 'Keep',
        collectedBy: { flag: 'b' },
        revealWhen: { flag: 'keep' },
        mapCell: 'n2_1',
    },
    { id: 'c', name: 'C', locationName: 'Keep', revealWhen: { flag: 'keep' }, mapCell: 'n3_1' },
    {
        id: 'd',
        name: 'D',
        locationName: 'Crypt',
        collectedBy: { flag: 'd' },
        revealWhen: { flag: 'crypt' },
        mapCell: 'n9_9',
    },
];
const load: CollectibleLoad = {
    status: 'ready',
    bySet: { jars: [{ id: 'j', name: 'Jar' }], rooms: ROOMS },
};

describe('MAP-29: the lists whose rows are map cells', () => {
    it('MAP-29: offers a switch for each list with rows on the map, and none before they load', () => {
        expect(cellListsOf(pack(), load)).toEqual([{ id: 'rooms', title: 'Rooms' }]);
        expect(cellListsOf(pack(), { status: 'loading' })).toEqual([]);
    });

    const marks = (level: SpoilerLevel, on: boolean) => {
        const m = cellsLeftOn({
            lists: cellListsOf(pack(), load),
            load,
            options: {
                showUncollected: true,
                showSecrets: true,
                showEntryExits: true,
                showWalkedTrail: true,
                groupPinsBelowZoom: 1,
                cellsLeft: { 'game:rooms': on },
            },
            gameId: 'game',
            scope: scopeAt(level),
            state: state({ flags: { a: true, b: false, d: false, crypt: false, keep: true } }),
            manifest: null,
        });
        return { left: [...m.left].sort(), unread: [...m.unread].sort() };
    };

    it.each<[SpoilerLevel, string[], string[]]>([
        ['all', ['n2_1', 'n9_9'], ['n3_1']],
        ['left', ['n2_1', 'n9_9'], ['n3_1']],
        ['found', ['n2_1'], ['n3_1']],
    ])(
        'MAP-29: at level %s, the cells left, and apart from them the ones not read; a found one never',
        (level, left, unread) => {
            expect(marks(level, true)).toEqual({ left, unread });
        },
    );

    it('MAP-29: marks nothing with its switch off', () => {
        expect(marks('all', false)).toEqual({ left: [], unread: [] });
    });
});

describe('ITEMS-74: the map names a namesSafe list’s rows as the sheet does', () => {
    const safePack = (): PackData => {
        const p = pack();
        return {
            ...p,
            catalogue: {
                ...p.catalogue,
                collectibles: p.catalogue.collectibles.map(c =>
                    c.id === 'rooms' ? { ...c, namesSafe: true } : c,
                ),
            },
        };
    };
    const marks = (pk: PackData) =>
        cellsLeftOn({
            lists: cellListsOf(pk, load),
            load,
            options: {
                showUncollected: true,
                showSecrets: true,
                showEntryExits: true,
                showWalkedTrail: true,
                groupPinsBelowZoom: 1,
                cellsLeft: { 'game:rooms': true },
            },
            gameId: 'game',
            scope: scopeAt('found'),
            state: state({ flags: { a: true, b: false, d: false, crypt: false, keep: false } }),
            manifest: null,
        });
    it('ITEMS-74: marks the cells of rows kept back at level 1, where their names are safe', () => {
        expect([...marks(pack()).left]).toEqual([]);
        expect([...marks(safePack()).left].sort()).toEqual(['n2_1', 'n9_9']);
    });
});

describe('MAP-30: a tap on a list of map cells', () => {
    it('MAP-30: turns its switch on, keeping the others, opens the map on the cells and shuts the sheet', () => {
        const calls: string[] = [];
        let saved: unknown = null;
        showCellsOnMap({
            cells: ['n2_1'],
            setId: 'rooms',
            gameId: 'game',
            locationId: 'keep',
            options: {
                showUncollected: true,
                showSecrets: true,
                showEntryExits: true,
                showWalkedTrail: true,
                groupPinsBelowZoom: 1,
                cellsLeft: { 'other:rooms': false },
            },
            setMapOptions: next => (saved = next.cellsLeft),
            focusCells: (cells, at) => calls.push(`focus ${cells.join()} at ${at}`),
            closeSheet: () => calls.push('close'),
            showMap: () => calls.push('map'),
        });
        expect(saved).toEqual({ 'other:rooms': false, 'game:rooms': true });
        expect(calls).toEqual(['focus n2_1 at keep', 'close', 'map']);
    });
});

describe('MAP-30: the outline lasts till the next place', () => {
    it('MAP-30: kept where it was tapped, dropped anywhere else', () => {
        const focus = { cells: ['n1_1'], seq: 1, applied: true, locationId: 'keep' };
        expect(cellFocusHere(focus, 'keep')).toBe(focus);
        expect(cellFocusHere(focus, 'crypt')).toBeNull();
        expect(cellFocusHere(null, 'keep')).toBeNull();
    });
});
