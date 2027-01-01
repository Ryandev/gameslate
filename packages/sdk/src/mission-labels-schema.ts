import { z } from 'zod';
import { CatalogueIdSchema } from './catalogue/id.js';
import { MISSION_LABELS_MAX, MISSION_LABEL_MAX_CHARS } from './mission-labels.js';

/* one line (no control characters or Unicode line/paragraph separators): a label is a row's
 * title and is quoted to the AI */
const MissionLabelSchema = z
    .string()
    .min(1)
    .max(MISSION_LABEL_MAX_CHARS)
    .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u, 'a label is one line of text');

/** Mission id → the title to show for it. */
export const MissionLabelsSchema = z
    .record(CatalogueIdSchema, MissionLabelSchema)
    .refine(
        labels => Object.keys(labels).length <= MISSION_LABELS_MAX,
        `at most ${MISSION_LABELS_MAX} labels`,
    );
export type MissionLabels = z.infer<typeof MissionLabelsSchema>;

/** A labels file as the core writes it (`labels/<id>.json`). */
export const MissionLabelsFileSchema = z
    .object({ schemaVersion: z.literal(1), missions: MissionLabelsSchema })
    .strict();
export type MissionLabelsFile = z.infer<typeof MissionLabelsFileSchema>;
