import { z } from 'zod';

/*
 * A pack may keep a list of its own that a built map asks for an entry of by its place in the list
 * (`GamePack.orderedLists`). A map built by an older plugin still asks by the old place, so a later
 * version may only add at the end. The record is pack id → list name → the facts' ids in order,
 * committed in the plugin's repo and written when a release is cut.
 */

const ListPlacesSchema = z.record(z.string(), z.record(z.string(), z.array(z.string())));

/** Pack id → list name → the ids of its facts, in the order their places are counted from 0. */
export type ListPlaces = z.infer<typeof ListPlacesSchema>;

/** Reads a recorded file's content once, at the boundary. */
export function parseListPlaces(json: unknown): ListPlaces {
    return ListPlacesSchema.parse(json);
}

interface PackWithLists {
    id: string;
    orderedLists?: Record<string, readonly string[]>;
}

/** The lists the packs declare now, and the ids of the packs that declare none. */
export function listPlacesOf(packs: readonly PackWithLists[]): {
    places: ListPlaces;
    without: string[];
} {
    const places: ListPlaces = {};
    const without: string[] = [];
    for (const pack of packs) {
        const lists = Object.entries(pack.orderedLists ?? {});
        if (lists.length === 0) {
            without.push(pack.id);
        } else {
            places[pack.id] = Object.fromEntries(lists.map(([name, ids]) => [name, [...ids]]));
        }
    }
    return { places, without };
}

function duplicateProblems(where: string, ids: readonly string[]): string[] {
    const first = new Map<string, number>();
    const problems: string[] = [];
    ids.forEach((id, place) => {
        const earlier = first.get(id);
        if (earlier === undefined) first.set(id, place);
        else problems.push(`${where}: "${id}" is listed twice (places ${earlier} and ${place})`);
    });
    return problems;
}

/**
 * What a later version broke: a recorded fact that is not at its place any more or is gone, a
 * recorded list that is gone, a fact listed twice. Facts added at the end, and new lists, are fine.
 */
export function listPlaceProblems(recorded: ListPlaces, current: ListPlaces): string[] {
    const problems = Object.entries(current).flatMap(([packId, lists]) =>
        Object.entries(lists).flatMap(([name, ids]) => duplicateProblems(`${packId}/${name}`, ids)),
    );
    for (const [packId, lists] of Object.entries(recorded)) {
        for (const [name, ids] of Object.entries(lists)) {
            const where = `${packId}/${name}`;
            const now = current[packId]?.[name];
            if (now === undefined) {
                problems.push(`${where}: the list is gone (it had ${ids.length} facts)`);
            } else {
                ids.forEach((id, place) => {
                    const placeNow = now.indexOf(id);
                    if (placeNow === place) return;
                    const said = placeNow < 0 ? 'is gone' : `is now place ${placeNow}`;
                    problems.push(`${where}: "${id}" was place ${place}, ${said}`);
                });
            }
        }
    }
    return problems;
}
