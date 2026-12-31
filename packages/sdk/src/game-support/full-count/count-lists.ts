import { z } from 'zod';
import { CollectibleEntrySchema, type CollectibleSet } from '../../catalogue/catalogue.js';
import { readPath } from '../../catalogue/read-path.js';
import type { StepShow } from '../../guide.js';
import { shownActorPicture } from '../../map/pin-picture.js';
import { tally, type BuiltGame, type FoundCounts, type FullCountInput } from './count-input.js';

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

/** Whether a `shows` picture is one the build made: what the app looks for (`subjectsOf`). */
const isBuiltPicture = (
    show: StepShow,
    iconOf: ReadonlyMap<string, string | undefined>,
    built: BuiltGame,
): boolean => {
    if ('actor' in show) return built.actors.has(shownActorPicture(show, built.actorNotes));
    const icon = 'item' in show ? iconOf.get(show.item) : show.icon;
    return icon !== undefined && built.icons.has(icon);
};

function countCollectibles({ catalogue, built }: FullCountInput): FoundCounts {
    const sets = catalogue.collectibles;
    const opened = new Set([
        ...sets.filter(s => s.counter !== undefined).map(s => s.id),
        ...catalogue.counters.flatMap(c => (c.opens ? [c.opens.checklist] : [])),
        ...sets.flatMap(s => s.entries ?? []).flatMap(e => (e.opens ? [e.opens.checklist] : [])),
    ]);
    const lists = sets.map(s => rowsOf(s, built));
    /* a list that can't be read here would pass for one with nothing in it */
    const isWhole = lists.every(l => l !== undefined);
    const rows = sets.flatMap((s, i) =>
        (lists[i] ?? []).map(r => ({ ...r, title: `${s.title}: ${r.name}` })),
    );
    return {
        'items.countOpensList': tally(
            sets,
            s => s.title,
            s => opened.has(s.id),
        ),
        ...(isWhole && {
            'missions.collectiblesOnMap': tally(
                rows,
                r => r.title,
                r => r.pinId !== undefined || r.mapCell !== undefined,
            ),
        }),
    };
}

/** What is counted of Items and Missions. */
export function countLists(input: FullCountInput): FoundCounts {
    const { catalogue, built } = input;
    const iconOf = new Map(catalogue.items.map(i => [i.id, i.icon]));
    const chapters = catalogue.walkthrough?.chapters ?? [];
    const steps = chapters.flatMap(c => c.steps);
    const side = catalogue.missions.filter(m => m.group === 'side');
    const main = catalogue.missions.filter(m => m.group === 'main');
    /* the first of each has nothing before it to wait for */
    const later = [...chapters.slice(1), ...steps.slice(1), ...main.slice(1), ...side];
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
        'missions.hiddenUntilReached': tally(later, title, t => t.revealWhen !== undefined),
    };
}
