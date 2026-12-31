import { guideSections, type Catalogue } from '@mabelguide/sdk';

/*
 * A mark that ticks something (a walkthrough step, a mission or one of its steps, a chest list, a Ref
 * or item-guide entry such as a boss or a "come back for this" note) is right only if the game's own
 * scripts say so, and the kit can't read them. So a game's disc or cartridge test holds each mark
 * against them, and names the marks it holds in `held-marks.ts`: the list that test loops over.
 * `marksNotHeld` lists every mark that isn't there. A mark is named by its kind and its id
 * (`step:<chapter id>/<step id>`, `mission:<id>`), so two rows that share an id never clear each other.
 * Why: on 2026-12-31 Super Mario RPG's story marks were checked against the cartridge's scripts and
 * its side quests' weren't: one ticked on entering a town, one a chapter late, and three wrong marks
 * passed all 163 tests.
 */

export interface MarksHeld {
    /** how many rows tick something */
    marks: number;
    /** a line for each that no held name covers */
    missing: string[];
    /** the chest lists whose entries live in a runtime file, so nothing here can look at their rows */
    notCheckable: string[];
    /** what was looked at, in a sentence, for the test's output */
    said: string;
}

interface Mark {
    /** what it is, in words */
    what: string;
    /** the name `HELD_MARKS` holds it by */
    key: string;
    /** the chest list's entries can't be read here */
    runtime?: boolean;
}

/* the walkthrough's steps, the missions and their steps, the chest lists, the Ref and item-guide entries */
function marksOf(cat: Catalogue): Mark[] {
    const chapters = cat.walkthrough?.chapters ?? [];
    return [
        ...chapters.flatMap(c =>
            c.steps
                .filter(s => s.done !== undefined)
                .map((s): Mark => ({ what: 'step', key: `step:${c.id}/${s.id}` })),
        ),
        ...cat.missions.flatMap((m): Mark[] => [
            { what: m.group === 'side' ? 'side quest' : 'mission', key: `mission:${m.id}` },
            ...(m.steps ?? []).map((s): Mark => ({
                what: 'mission step',
                key: `mission-step:${m.id}/${s.id}`,
            })),
        ]),
        ...cat.collectibles
            .filter(
                set =>
                    set.localSource !== undefined ||
                    (set.entries ?? []).some(e => e.collectedBy !== undefined),
            )
            .map((set): Mark => ({
                what: 'chest list',
                key: `chest:${set.id}`,
                runtime: set.localSource !== undefined,
            })),
        ...guideSections(cat.reference, cat.itemGuide).flatMap(section =>
            section.entries
                .filter(e => e.done !== undefined)
                .map((e): Mark => ({ what: 'Ref entry', key: `ref:${section.id}/${e.id}` })),
        ),
    ];
}

/** The marks of a pack that no name in `held` covers (`HELD_MARKS`' kind-and-id names). */
export function marksNotHeld(cat: Catalogue, held: readonly string[]): MarksHeld {
    const marks = marksOf(cat);
    if (marks.length === 0)
        return {
            marks: 0,
            missing: [],
            notCheckable: [],
            said: 'nothing in this pack ticks anything: no marks to hold',
        };
    const missing = marks
        .filter(m => !held.includes(m.key))
        .map(m =>
            m.runtime === true
                ? `${m.what} ${m.key} is not checkable here (its entries are read from a runtime file) and is held by no test of the game's own scripts: name "${m.key}" in HELD_MARKS`
                : `${m.what} ${m.key} is held by no test of the game's own scripts: name "${m.key}" in HELD_MARKS`,
        );
    return {
        marks: marks.length,
        missing,
        notCheckable: marks.filter(m => m.runtime === true).map(m => m.key),
        said: `${marks.length} marks, ${missing.length} not held`,
    };
}
