import { z } from 'zod';
import { CollectibleEntrySchema } from '../../catalogue/catalogue-schema.js';
import type { CollectibleEntry, CollectibleSet } from '../../catalogue/catalogue-schema.js';
import { readPath } from '../../catalogue/read-path.js';
import { countersOnItems, findCounterChecklist } from '../../counter-opens.js';
import { tally } from './count-input.js';
import type { BuiltGame, FoundCounts, FullCountInput } from './count-input.js';
import { builtPinIds } from './count-pins.js';
import { countHidden, isBuiltPicture, saysAPlace } from './count-lists.js';

/* Items' and Missions' features that the pack and its built lists settle (SUPPORT-50). */

const RowsSchema = z.array(CollectibleEntrySchema);

/* a set's rows; undefined when they are built on the player's PC and that build isn't here */
function rowsOf(set: CollectibleSet, built: BuiltGame | undefined) {
    if (set.entries) return set.entries;
    if (!set.localSource || !built) return undefined;
    const { file, key } = set.localSource;
    const rows = RowsSchema.safeParse(readPath(built.lists.get(file.split('/').at(-1) ?? ''), key));
    return rows.success ? rows.data : undefined;
}

function countCollectibles({ catalogue, built }: FullCountInput): FoundCounts {
    const sets = catalogue.collectibles;
    const opened = new Set([
        ...[...countersOnItems(catalogue)].map(id => findCounterChecklist(catalogue, id)?.id),
        ...sets.flatMap(s => s.entries ?? []).flatMap(e => (e.opens ? [e.opens.checklist] : [])),
    ]);
    const lists = sets.map(s => rowsOf(s, built));
    const rows = sets.flatMap((s, i) =>
        (lists[i] ?? []).map(r => ({ ...r, title: `${s.title}: ${r.name}` })),
    );
    const placed = rows.filter(saysAPlace);
    const pins = built && builtPinIds(built);
    const opensMap = (r: CollectibleEntry) =>
        r.mapCell !== undefined || (r.pinId !== undefined && (pins?.has(r.pinId) ?? false));
    /* a list that can't be read here would pass for one with nothing in it, and a pin for one there */
    const isSettled =
        lists.every(l => l !== undefined) && (pins || rows.every(r => r.pinId === undefined));
    const leftOut = rows.length - placed.length;
    return {
        'items.countOpensList': tally(
            sets,
            s => s.title,
            s => opened.has(s.id),
        ),
        ...(isSettled && {
            'missions.collectiblesOnMap': {
                ...tally(placed, r => r.title, opensMap),
                ...(leftOut > 0 ? { leftOut } : {}),
            },
        }),
    };
}

/** What is counted of Items and Missions. */
export function countLists(input: FullCountInput): FoundCounts {
    const { catalogue, built } = input;
    const iconOf = new Map(catalogue.items.map(i => [i.id, i.icon]));
    const steps = (catalogue.walkthrough?.chapters ?? []).flatMap(c => c.steps);
    const side = catalogue.missions.filter(m => m.group === 'side');
    const title = (t: { title: string }) => t.title;
    return {
        ...countCollectibles(input),
        ...(built && {
            'missions.stepPictures': tally(steps, title, s =>
                (s.shows ?? []).some(show => isBuiltPicture(show, iconOf, built)),
            ),
        }),
        'missions.side': tally(side, title, () => true),
        'missions.rewards': tally(side, title, m => m.reward !== undefined),
        'missions.progress': tally(
            side.filter(m => m.progress !== undefined || (m.steps?.length ?? 0) > 1),
            title,
            () => true,
        ),
        'missions.hiddenUntilReached': countHidden(catalogue),
    };
}
