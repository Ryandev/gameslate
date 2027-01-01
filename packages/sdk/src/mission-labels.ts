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

/** Location id → the name the player's build gave it (`local-assets/<game>/manifest.json`). */
export type LocationNames = Record<string, string>;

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
