import type { Catalogue } from '@mabelguide/sdk';

/*
 * A mark that ticks something (a walkthrough step, a mission or one of its steps, a chest list, a Ref
 * entry such as a boss or a "come back for this" note) is right only if the game's own scripts say so,
 * and the kit can't read them. So a game's disc or cartridge test holds each mark against them, and
 * names the ids it holds in `held-marks.ts`: the list that test loops over. `marksNotHeld` lists every
 * mark whose id isn't there. Why: on 2026-12-31 Super Mario RPG's story marks were checked against the
 * cartridge's scripts and its side quests' weren't: one ticked on entering a town, one a chapter late,
 * and three wrong marks passed all 163 tests.
 */

export interface MarksHeld {
    /** how many rows tick something */
    marks: number;
    /** a line for each that no held id names */
    missing: string[];
    /** what was looked at, in a sentence, for the test's output */
    said: string;
}

/** Every row of the catalogue that ticks something, as `[what it is, its id]`. */
function marksOf(cat: Catalogue): Array<[string, string]> {
    const chapters = cat.walkthrough?.chapters ?? [];
    return [
        ...chapters.flatMap(c =>
            c.steps.filter(s => s.done !== undefined).map((s): [string, string] => ['step', s.id]),
        ),
        ...cat.missions.flatMap((m): Array<[string, string]> => [
            [m.group === 'side' ? 'side quest' : 'mission', m.id],
            ...(m.steps ?? []).map((s): [string, string] => ['mission step', `${m.id}/${s.id}`]),
        ]),
        ...cat.collectibles
            .filter(set => (set.entries ?? []).some(e => e.collectedBy !== undefined))
            .map((set): [string, string] => ['chest list', set.id]),
        ...cat.reference.flatMap(section =>
            section.entries
                .filter(e => e.done !== undefined)
                .map((e): [string, string] => ['Ref entry', e.id]),
        ),
    ];
}

/** The marks of a pack that no id in `held` names: a mission step is `<mission id>/<step id>`. */
export function marksNotHeld(cat: Catalogue, held: readonly string[]): MarksHeld {
    const marks = marksOf(cat);
    if (marks.length === 0)
        return {
            marks: 0,
            missing: [],
            said: 'nothing in this pack ticks anything: no marks to hold',
        };
    const missing = marks
        .filter(([, id]) => !held.includes(id))
        .map(([kind, id]) => `${kind} ${id} is held by no test of the game's own scripts`);
    return {
        marks: marks.length,
        missing,
        said: `${marks.length} marks, ${missing.length} not held`,
    };
}
