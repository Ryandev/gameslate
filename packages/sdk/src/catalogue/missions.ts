import { z } from 'zod';
import { duplicates } from '../arrays.js';
import { CatalogueIdSchema } from './id.js';
import { PackConditionSchema } from '../condition-schema.js';
import { entryFactProblems, RewardSchema } from '../facts.js';
import { StepShowSchema } from '../guide.js';
import { rowPinOrderProblems } from '../row-pins.js';
import { RowPinsSchema } from '../row-pins-schema.js';

/* A catalogue's missions (catalogue.ts re-exports them): split out to keep that file readable. */

const Id = CatalogueIdSchema;

export const MissionStepSchema = z
    .object({ id: Id, label: z.string().min(1), done: PackConditionSchema })
    .strict();

export const MissionSchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        group: z.enum(['main', 'side']),
        /** heading this mission is shown under (e.g. "Spiritual Stones", "House of Skulltula") */
        section: z.string().optional(),
        /** the older name of `where`, drawn as the Where line when `where` is absent (sdk
         * 0.5.18; drawn nowhere before it). A mission names one or the other, never both */
        location: z.string().optional(),
        /** where it happens, what it takes and what it gives, drawn as the labelled lines Where,
         * Needs, Reward before `detail` (design rule 10, MISSIONS-23, sdk 0.5.18) */
        where: z.string().min(1).optional(),
        needsText: z.string().min(1).optional(),
        reward: RewardSchema.optional(),
        detail: z.string().optional(),
        done: PackConditionSchema,
        /** the mission reads Failed while this holds and `done` doesn't (a done mission stays
         * done, `getMissionStatus`); absent = the game has no failed state for it */
        failed: PackConditionSchema.optional(),
        /** shown only while this holds (e.g. adult-only quests) */
        availableWhen: PackConditionSchema.optional(),
        /** the mission is on the page only while this isn't unmet, as a Ref entry's `when`; unlike
         * `availableWhen` it is no sign the player reached the mission (MISSIONS-41) */
        when: PackConditionSchema.optional(),
        /** its title is safe to show before it's reached once this holds (SPOILERS-06, sdk 0.6.0) */
        revealWhen: PackConditionSchema.optional(),
        progress: z
            .object({ counter: Id, target: z.number().int().positive() })
            .strict()
            .optional(),
        steps: z.array(MissionStepSchema).optional(),
        /** where its next part is: Show on map opens the first whose `when` holds, while the
         * mission is still to do (MISSIONS-55, sdk 0.46.0) */
        pins: RowPinsSchema.optional(),
        /** who or what it is about, one or two pictures the pack already has, drawn at its row's
         * head (MISSIONS-59, sdk 0.49.0); never more than its own words tell */
        shows: z.array(StepShowSchema).min(1).max(2).optional(),
        /** prompt for the "Ask Guide" button */
        ask: z.string().optional(),
    })
    .strict();
export type CatalogueMission = z.infer<typeof MissionSchema>;

/** What a whole section of missions shares, said once under its title rather than on every
 * mission (MISSIONS-20, sdk 0.4.5), and when it may be drawn at all (SPOILERS-29) */
export const MissionSectionSchema = z
    .object({
        /** a mission `section` this describes */
        section: z.string().min(1),
        note: z.string().min(1).optional(),
        /** below spoiler level 3 the section, its heading and note and its quests (counts
         * included), is left out until this holds (SPOILERS-29, sdk 0.7.5) */
        revealWhen: PackConditionSchema.optional(),
    })
    .strict()
    .refine(s => s.note !== undefined || s.revealWhen !== undefined, {
        message: 'a section gives a note, a revealWhen or both',
    });
export type MissionSection = z.infer<typeof MissionSectionSchema>;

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
