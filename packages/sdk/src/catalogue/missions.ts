import { duplicates } from '../arrays.js';
import { entryFactProblems } from '../facts.js';
import { rowPinOrderProblems } from '../row-pins.js';
import type { CatalogueMission, MissionSection } from './missions-schema.js';

/* a section entry names a section some mission is shown under, once */
export function checkMissionSections(cat: {
    missions: readonly CatalogueMission[];
    missionSections?: readonly MissionSection[];
}): string[] {
    const named = new Set(cat.missions.flatMap(m => (m.section === undefined ? [] : [m.section])));
    const sections = (cat.missionSections ?? []).map(s => s.section);
    return [
        ...sections
            .filter(s => !named.has(s))
            .map(s => `missionSections: no mission is in section "${s}"`),
        ...duplicates(sections).map(s => `missionSections: section "${s}" is listed twice`),
    ];
}

/** The place a mission's Where line gives: `where`, else the older `location` (MISSIONS-23). */
export function findMissionWhere(m: CatalogueMission): string | undefined {
    return m.where ?? m.location;
}

/** A blank fact, tiers out of order, a place given twice, as `where` and `location`, and a pin
 * never reached. */
export function checkMissionFacts(cat: { missions: readonly CatalogueMission[] }): string[] {
    return cat.missions.flatMap(m => [
        ...entryFactProblems(`mission ${m.id}`, m),
        ...(m.where !== undefined && m.location !== undefined
            ? [`mission ${m.id}: gives both where and location (location is where's older name)`]
            : []),
        ...rowPinOrderProblems({ where: `mission ${m.id}`, pins: m.pins ?? [] }),
    ]);
}

/** The items the missions show, with where, for the pack check (MISSIONS-59). */
export const missionItemReferences = (missions: readonly CatalogueMission[]): [string, string][] =>
    missions.flatMap(m =>
        (m.shows ?? []).flatMap((s): [string, string][] =>
            'item' in s ? [[`mission ${m.id}.shows`, s.item]] : [],
        ),
    );

/** What checkCatalogue checks of a catalogue's missions: section notes and every mission's facts. */
export function checkMissions(cat: {
    missions: readonly CatalogueMission[];
    missionSections?: readonly MissionSection[];
}): string[] {
    return [...checkMissionSections(cat), ...checkMissionFacts(cat)];
}
