import { z } from 'zod';
import { CatalogueIdSchema } from './catalogue/catalogue.js';

/*
 * Mission labels: the game's own names for a pack's missions (Super Mario 64's star names). They
 * are the publisher's text, so a catalogue commits numbered titles ("Star 1") and the plugin's
 * extractor reads the real names from the player's files (.claude/rules/data-licensing.md). It
 * returns them as a `labels` asset output; the core writes `local-assets/<game>/labels/<id>.json`,
 * and the daemon applies them to the pack it serves and hands them to the pack's code, so the
 * app and the AI show the same titles.
 */

export const MISSION_LABEL_MAX_CHARS = 200;
export const MISSION_LABELS_MAX = 5000;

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

/** Location id → the name the player's build gave it (`local-assets/<game>/manifest.json`). */
export type LocationNames = Record<string, string>;

/** A labels file as the core writes it (`labels/<id>.json`). */
export const MissionLabelsFileSchema = z
    .object({ schemaVersion: z.literal(1), missions: MissionLabelsSchema })
    .strict();
export type MissionLabelsFile = z.infer<typeof MissionLabelsFileSchema>;

/* what the labels do to a catalogue, and the context a pack's code gets: in a module of their own, which
 * the sandbox guest can import without zod (TEMPLATE-31) */
export {
    ambiguousMissionLabels,
    applyMissionLabels,
    checkMissionLabels,
    createPackViewContext,
    noLabelsContext,
    unknownMissionLabels,
    type PackViewContext,
} from './pack-view-context.js';
