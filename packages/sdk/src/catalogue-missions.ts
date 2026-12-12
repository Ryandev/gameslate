import { z } from 'zod';
import { duplicates } from './arrays.js';
import { CatalogueIdSchema } from './catalogue-id.js';
import { ConditionSchema } from './condition.js';

/* A catalogue's missions (catalogue.ts re-exports them): split out to keep that file readable. */

const Id = CatalogueIdSchema;

export const MissionStepSchema = z
    .object({ id: Id, label: z.string().min(1), done: ConditionSchema })
    .strict();

export const MissionSchema = z
    .object({
        id: Id,
        title: z.string().min(1),
        group: z.enum(['main', 'side']),
        /** heading this mission is shown under (e.g. "Spiritual Stones", "House of Skulltula") */
        section: z.string().optional(),
        location: z.string().optional(),
        detail: z.string().optional(),
        done: ConditionSchema,
        /** the mission reads Failed while this holds and `done` doesn't (a done mission stays
         * done, `getMissionStatus`); absent = the game has no failed state for it */
        failed: ConditionSchema.optional(),
        /** shown only while this holds (e.g. adult-only quests) */
        availableWhen: ConditionSchema.optional(),
        progress: z
            .object({ counter: Id, target: z.number().int().positive() })
            .strict()
            .optional(),
        steps: z.array(MissionStepSchema).optional(),
        /** prompt for the "Ask Guide" button */
        ask: z.string().optional(),
    })
    .strict();
export type CatalogueMission = z.infer<typeof MissionSchema>;

/** What a whole section of missions shares, said once under its title rather than on every
 * mission (MISSIONS-20, sdk 0.4.5) */
export const MissionSectionSchema = z
    .object({
        /** a mission `section` this describes */
        section: z.string().min(1),
        note: z.string().min(1),
    })
    .strict();
export type MissionSection = z.infer<typeof MissionSectionSchema>;

/* a section note names a section some mission is shown under, once */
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
        ...duplicates(sections).map(s => `missionSections: section "${s}" has two notes`),
    ];
}
