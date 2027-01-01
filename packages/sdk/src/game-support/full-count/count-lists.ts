import type { Catalogue, CollectibleEntry } from '../../catalogue/catalogue-schema.js';
import type { CatalogueMission } from '../../catalogue/missions-schema.js';
import type { StepShow } from '../../guide-schema.js';
import { shownActorPicture } from '../../map/pin-picture.js';
import { notMetWhenEmpty } from '../support-counted.js';
import { tally } from './count-input.js';
import type { BuiltGame, FoundCount } from './count-input.js';

/** Whether a `shows` picture is one the build made: what the app looks for (`subjectsOf`). */
export const isBuiltPicture = (
    show: StepShow,
    iconOf: ReadonlyMap<string, string | undefined>,
    built: BuiltGame,
): boolean => {
    if ('actor' in show) return built.actors.has(shownActorPicture(show, built.actorNotes));
    const icon = 'item' in show ? iconOf.get(show.item) : show.icon;
    return icon !== undefined && built.icons.has(icon);
};

/* a row that opens the Map, or that says where it is in words */
export const saysAPlace = (r: CollectibleEntry) =>
    [r.pinId, r.mapCell, r.where, r.locationId, r.locationName].some(v => v !== undefined);

/*
 * The chapters, steps and quests after the first whose name waits. A chapter or a step not reached is
 * hidden by itself, and its `revealWhen` says when it may be told early; a quest is named from the start
 * unless its own or its section's `revealWhen` waits, or it isn't on the page yet (SPOILERS-10).
 */
export function countHidden({ walkthrough, missions, missionSections }: Catalogue): FoundCount {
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
