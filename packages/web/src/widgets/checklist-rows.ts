import {
    collectibleRowStatus,
    evaluate,
    spoilerKey,
    type CollectibleEntry,
    type CollectibleStatus,
    type GameManifest,
    type GameState,
    type SpoilerLevel,
    type SpoilerView,
} from '@mabelguide/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { foundOf } from './Spoilers.js';

export interface ChecklistFilter {
    /** the sheet's own All filter, against its default Missing */
    showAll: boolean;
    /** the game's spoiler level: below "Everything" it decides, as an option does (SPOILERS-09) */
    level: SpoilerLevel;
    /** ITEMS-22: the found leave the list */
    hideFound: boolean;
    /** ITEMS-44: a set listing only what's left (`rows: 'left'`): the found are never named */
    leftOnly?: boolean;
}

/**
 * The rows a checklist names, the "?" rows it draws, and how many not found it keeps back
 * unnamed. Below
 * level 3, or with "Hide items found" on, the sheet's own filter is ignored. A row whose state
 * isn't read is named unless the level keeps it back: unknown is never counted as not found
 * (fail-loud.md).
 */
export function checklistRowsShown<R extends { status: CollectibleStatus; view: SpoilerView }>(
    rows: readonly R[],
    filter: ChecklistFilter,
): { shown: R[]; unseen: R[]; notFoundHidden: number } {
    const optionOn = filter.level !== 'all' || filter.hideFound;
    const named = (status: CollectibleStatus): boolean => {
        switch (status) {
            case 'untracked':
            case 'missing':
                return true;
            case 'collected':
                if (filter.leftOnly === true) return false;
                return optionOn ? !filter.hideFound : filter.showAll;
        }
    };
    return {
        shown: rows.filter(r => r.view === 'shown' && named(r.status)),
        unseen: rows.filter(r => r.view === 'masked'),
        /* SPOILERS-22: a row not read isn't counted as not found, not even without a number */
        notFoundHidden: rows.filter(r => r.view === 'withheld' && r.status !== 'untracked').length,
    };
}

export interface ChecklistRow {
    entry: CollectibleEntry;
    status: CollectibleStatus;
    /** what the game's spoiler level draws of it (SPOILERS-09) */
    view: SpoilerView;
    /** the row's place heading is a real place the level already names, not its own name (ITEMS-82) */
    placed: boolean;
}

/**
 * A "?" row can go under its place's heading when the place is one the level names; the rest,
 * and every row of a list of what's left (a count, ITEMS-84), stay in the bottom block.
 */
export function splitUnseen<R extends { placed: boolean }>(
    unseen: readonly R[],
    counted: boolean,
): { placed: R[]; rest: R[] } {
    return {
        placed: counted ? [] : unseen.filter(r => r.placed),
        rest: counted ? [...unseen] : unseen.filter(r => !r.placed),
    };
}

/**
 * Each entry in the list now, with its state and what the spoiler level draws of it
 * (SPOILERS-09); an entry out of the list (its `when` unmet, ITEMS-43) is left out. The sheet and
 * the map's marks (MAP-29) both read the rows by this.
 */
export function checklistRows(o: {
    scope: SpoilerScope;
    setId: string;
    /** the set's `namesSafe` (ITEMS-64): every row's name is safe, found or not */
    namesSafe?: boolean;
    entries: readonly CollectibleEntry[];
    state: GameState;
    /** the name of the place heading the row's group */
    placeName: (entry: CollectibleEntry) => string;
}): ChecklistRow[] {
    return o.entries.flatMap(entry => {
        const status = collectibleRowStatus(entry, o.state);
        if (status === null) return [];
        const place = o.placeName(entry);
        const namesSafe = o.namesSafe === true;
        const view = o.scope.view(
            spoilerKey.row(o.setId, entry.id),
            {
                found: foundOf(status),
                safe: namesSafe
                    ? 'met'
                    : entry.revealWhen
                      ? evaluate(entry.revealWhen, o.state)
                      : undefined,
                kind: 'find',
            },
            /* its place heads its group: an area not visited keeps the row back (SPOILERS-07); a
             * namesSafe row's own name never does, so a row named for a place (a planet) still
             * shows, while a different unvisited place heading it still holds it (ITEMS-74) */
            namesSafe ? (place === entry.name ? [] : [place]) : [entry.name, place],
        );
        /* a place equal to the entry's own name is the fallback for no place (`entryPlaceName`) */
        const placed = place !== entry.name && !o.scope.namesUnseen(place);
        return [{ entry, status, view, placed }];
    });
}

/**
 * Rows by the place heading naming them, the player's own place first (ITEMS-21). A row with no
 * place (`hasPlace` false) goes in `placeless`, in order, with no heading to name it (ITEMS-101).
 */
export function groupRows<R extends { entry: CollectibleEntry }>(
    rows: readonly R[],
    name: (e: CollectibleEntry) => string,
    here: string | undefined,
    hasPlace: (e: CollectibleEntry) => boolean,
): { groups: [string, R[]][]; placeless: R[] } {
    const groups = new Map<string, R[]>();
    const placeless: R[] = [];
    for (const r of rows) {
        if (!hasPlace(r.entry)) {
            placeless.push(r);
            continue;
        }
        const g = name(r.entry);
        groups.set(g, [...(groups.get(g) ?? []), r]);
    }
    return {
        groups: [...groups.entries()].sort(([a], [b]) => (a === here ? -1 : b === here ? 1 : 0)),
        placeless,
    };
}

/**
 * Whether a row has a place at all: a registry place by its id, its own `locationName`, or a name
 * that is itself a registry place (a planet, ITEMS-74). The rest have none (ITEMS-101).
 */
export const entryHasPlace =
    (manifest: GameManifest | null) =>
    (e: CollectibleEntry): boolean =>
        Boolean(
            (e.locationId && manifest?.locations?.[e.locationId]?.name) ||
            e.locationName ||
            Object.values(manifest?.locations ?? {}).some(l => l.name === e.name),
        );

/** A row's place as its group heading names it: the registry's name, else the entry's own. */
export const entryPlaceName =
    (manifest: GameManifest | null) =>
    (e: CollectibleEntry): string =>
        (e.locationId && manifest?.locations?.[e.locationId]?.name) || e.locationName || e.name;
