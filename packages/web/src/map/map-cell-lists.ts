import { mapCellMarks, type GameManifest, type GameState, type PackData } from '@mabelguide/sdk';
import { cellListKey, type CellList, type MapOptions } from './map-types.js';
import type { PlacedCellFocus } from '../hooks/useShellState.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { checklistRows, entryPlaceName } from '../widgets/checklist-rows.js';
import type { CollectibleLoad } from '../widgets/useCollectibleEntries.js';

/*
 * MAP-29: the checklists whose rows are map cells (an entry's `mapCell`), each a Map Options
 * switch, and the cells left in those switched on, as their lists read them.
 */

/** The pack's lists with loaded rows that name a map cell, in the catalogue's order. */
export function cellListsOf(pack: PackData | undefined, load: CollectibleLoad): CellList[] {
    if (!pack || load.status !== 'ready') return [];
    return pack.catalogue.collectibles
        .filter(set => (load.bySet[set.id] ?? []).some(e => e.mapCell !== undefined))
        .map(set => ({
            id: set.id,
            title: set.title,
            ...(set.namesSafe === true ? { namesSafe: true } : {}),
        }));
}

/** The cells to veil, left to find, and to edge dashed, not read (fail-loud.md, design rule 8). */
export interface CellMarkSets {
    left: ReadonlySet<string>;
    unread: ReadonlySet<string>;
}

export function cellsLeftOn(o: {
    lists: readonly CellList[];
    load: CollectibleLoad;
    options: MapOptions;
    gameId: string | null;
    scope: SpoilerScope;
    state: GameState | null;
    manifest: GameManifest | null;
}): CellMarkSets {
    const { load, state } = o;
    const marks = { left: new Set<string>(), unread: new Set<string>() };
    if (!state || load.status !== 'ready') return marks;
    for (const list of o.lists) {
        if (o.options.cellsLeft?.[cellListKey(o.gameId, list.id)] !== true) continue;
        const rows = checklistRows({
            scope: o.scope,
            setId: list.id,
            namesSafe: list.namesSafe,
            entries: load.bySet[list.id] ?? [],
            state,
            placeName: entryPlaceName(o.manifest),
        });
        const m = mapCellMarks(rows, o.scope.level);
        for (const cell of m.left) marks.left.add(cell);
        for (const cell of m.untracked) marks.unread.add(cell);
    }
    return marks;
}

/** MAP-30: a tap on a list of map cells: its switch on, the map on the cells, the sheet shut. */
export function showCellsOnMap(o: {
    cells: readonly string[];
    setId: string;
    gameId: string | null;
    locationId: string;
    options: MapOptions;
    setMapOptions: (next: MapOptions) => void;
    focusCells: (cells: readonly string[], locationId: string) => void;
    closeSheet: () => void;
    showMap: () => void;
}): void {
    o.setMapOptions(withCellList(o.options, o.gameId, o.setId, true));
    o.focusCells(o.cells, o.locationId);
    o.closeSheet();
    o.showMap();
}

/** MAP-30: the focus while the player is still where they tapped; the next place drops it. */
export const cellFocusHere = (
    focus: PlacedCellFocus | null,
    locationId: string | undefined,
): PlacedCellFocus | null => (focus && focus.locationId === locationId ? focus : null);

/** MAP-29: each list's Map Options switch, on or off as saved for this game. */
export const cellListSwitches = (
    lists: readonly CellList[],
    options: MapOptions,
    gameId: string | null | undefined,
) => lists.map(l => ({ ...l, shown: options.cellsLeft?.[cellListKey(gameId, l.id)] === true }));

/** MAP-29: the options with a list's switch turned on or off, the others kept. */
export const withCellList = (
    options: MapOptions,
    gameId: string | null | undefined,
    id: string,
    on: boolean,
): MapOptions => ({
    ...options,
    cellsLeft: { ...options.cellsLeft, [cellListKey(gameId, id)]: on },
});

/** MAP-29: Map Options' switches for the lists, and what turning one does. */
export const cellListOptions = (
    lists: readonly CellList[],
    options: MapOptions,
    gameId: string | null | undefined,
    onChange: (next: MapOptions) => void,
) => ({
    cellLists: cellListSwitches(lists, options, gameId),
    onToggleCellList: (id: string, on: boolean) => onChange(withCellList(options, gameId, id, on)),
});
