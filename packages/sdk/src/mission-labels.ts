import { z } from 'zod';
import { CatalogueIdSchema, type Catalogue } from './catalogue/catalogue.js';
import { guard } from './guard.js';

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

/** A labels file as the core writes it (`labels/<id>.json`). */
export const MissionLabelsFileSchema = z
    .object({ schemaVersion: z.literal(1), missions: MissionLabelsSchema })
    .strict();
export type MissionLabelsFile = z.infer<typeof MissionLabelsFileSchema>;

/** The labelled mission ids the catalogue doesn't have: labels built for another version. */
export function unknownMissionLabels(catalogue: Catalogue, labels: MissionLabels): string[] {
    const known = new Set(catalogue.missions.map(m => m.id));
    return Object.keys(labels).filter(id => !known.has(id));
}

/** Throws naming the labels whose mission the catalogue doesn't have. */
export function checkMissionLabels(catalogue: Catalogue, labels: MissionLabels): void {
    const unknown = unknownMissionLabels(catalogue, labels);
    guard(
        !(unknown.length > 0),
        `labels for missions the pack doesn't have: ${unknown.join(', ')}`,
    );
}

/**
 * The catalogue with each extracted label as its mission's title. A mission without one keeps
 * the committed, numbered title: nothing extracted yet is the normal case before a build.
 */
export function applyMissionLabels(catalogue: Catalogue, labels: MissionLabels): Catalogue {
    checkMissionLabels(catalogue, labels);
    return {
        ...catalogue,
        missions: catalogue.missions.map(m => {
            const title = labels[m.id];
            return title === undefined ? m : { ...m, title };
        }),
    };
}

/**
 * What a pack's code (`describeState`, `ui.statusStrip`, `ui.timelines`) gets beside the state.
 * The core always passes one; a caller from before sdk 0.3.31 (a plugin's own tests) may not, so
 * a hook that names missions defaults it: `(state, context = noLabelsContext(catalogue)) => …`.
 */
export interface PackViewContext {
    /** the labels extracted on the player's PC, by mission id (empty before a build) */
    readonly missionLabels: Readonly<MissionLabels>;
    /** the title the app shows for a mission: its extracted label, else the catalogue's title.
     * Throws for an id the catalogue doesn't have. */
    missionTitle(missionId: string): string;
}

export function createPackViewContext(
    catalogue: Catalogue,
    labels: MissionLabels,
): PackViewContext {
    const titles = new Map(
        applyMissionLabels(catalogue, labels).missions.map(m => [m.id, m.title]),
    );
    return {
        missionLabels: labels,
        missionTitle: id => {
            const title = titles.get(id);
            guard(title !== undefined, `no mission "${id}" in the catalogue`);
            return title;
        },
    };
}

/** The context with no labels: every mission by its committed title. */
export function noLabelsContext(catalogue: Catalogue): PackViewContext {
    return createPackViewContext(catalogue, {});
}
