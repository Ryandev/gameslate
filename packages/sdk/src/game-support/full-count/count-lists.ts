import { z } from 'zod';
import {
    CollectibleEntrySchema,
    type Catalogue,
    type CollectibleEntry,
    type CollectibleSet,
} from '../../catalogue/catalogue.js';
import { readPath } from '../../catalogue/read-path.js';
import type { CatalogueMission } from '../../catalogue/missions.js';
import type { StepShow } from '../../guide.js';
import { shownActorPicture } from '../../map/pin-picture.js';
import { countersOnItems, findCounterChecklist } from '../../counter-opens.js';
import { notMetWhenEmpty } from '../support-counted.js';
import {
    tally,
    type BuiltGame,
    type FoundCount,
    type FoundCounts,
    type FullCountInput,
} from './count-input.js';
import { builtPinIds } from './count-pins.js';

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

/* a row that opens the Map, or that says where it is in words */
const saysAPlace = (r: CollectibleEntry) =>
    [r.pinId, r.mapCell, r.where, r.locationId, r.locationName].some(v => v !== undefined);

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

/*
 * The chapters, steps and quests after the first whose name waits. A chapter or a step not reached is
 * hidden by itself, and its `revealWhen` says when it may be told early; a quest is named from the start
 * unless its own or its section's `revealWhen` waits, or it isn't on the page yet (SPOILERS-10).
 */
function countHidden({ walkthrough, missions, missionSections }: Catalogue): FoundCount {
    const chapters = walkthrough?.chapters ?? [];
    const guide = [chapters, chapters.flatMap(c => c.steps)].flatMap(rows =>
        rows.slice(1).map(({ title, revealWhen }) => ({
            title,
            waits: revealWhen === undefined || notMetWhenEmpty(revealWhen),
        })),
    );
    const sections = new Map((missionSections ?? []).map(s => [s.section, s.revealWhen]));
    const waits = (m: CatalogueMission) =>
        [
            m.revealWhen,
            m.availableWhen,
            m.when,
            m.section === undefined ? undefined : sections.get(m.section),
        ].some(notMetWhenEmpty);
    const inGroup = (group: string) => missions.filter(m => m.group === group);
    const quests = [...inGroup('main').slice(1), ...inGroup('side')].map(m => ({
        title: m.title,
        waits: waits(m),
    }));
    return tally(
        [...guide, ...quests],
        t => t.title,
        t => t.waits,
    );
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
