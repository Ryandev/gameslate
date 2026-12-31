import { z } from 'zod';
import {
    FEATURE_IDS,
    FEATURE_LIST,
    FEATURE_VALUES,
    type FeatureDef,
    type FeatureValue,
} from './support-features.js';
import { ProofSchema } from './support-proof-schema.js';
import { NAME_MAX_CHARS, playerText, REASON_MAX_CHARS } from './support-text.js';

/*
 * The `features` of a support record (docs/specs/game-support.md, SUPPORT-22): one entry for each
 * id of the sdk's list, every one required except what the app gives every game alike, which the
 * sdk fills in.
 */

/** yes: the game has it; partial: some of it (the note says what, for a player); no: not yet;
 * na: it makes no sense in this game (a puzzle game's map), left out of the score, with a reason
 * in `notInGameReasons`. */
export const FeatureSchema = z.enum(FEATURE_VALUES);
export type Feature = FeatureValue;

/** Words a reason for `na` must have at least: "the board is flat", not "n/a". */
export const MIN_REASON_WORDS = 2;

const wordCount = (text: string): number => text.trim().split(/\s+/).filter(Boolean).length;

export const FeatureEntrySchema = z
    .object({
        state: FeatureSchema,
        /** for a partial: what is there and what is not, in words for players */
        note: playerText(NAME_MAX_CHARS).optional(),
        /** for a `yes` no pack can show: the test or the run that showed it */
        seen: playerText(REASON_MAX_CHARS).optional(),
        /** a test or a look that shows the mark (SUPPORT-30); optional, so older records load */
        proof: ProofSchema.optional(),
    })
    .strict();
export type FeatureEntryRecord = z.infer<typeof FeatureEntrySchema>;

export const FeaturesSchema = z.record(z.string(), FeatureEntrySchema);
export type Features = z.infer<typeof FeaturesSchema>;

/** The app's features, `yes` for every game. */
export const APP_GIVEN: Features = Object.fromEntries(
    FEATURE_LIST.filter(f => 'appGives' in f).map(f => [f.id, { state: 'yes' }]),
);

/** The record's features with what the app gives every game filled in where it left them out. */
export const withAppGiven = (features: Features): Features => ({ ...APP_GIVEN, ...features });

type Problem = [string[], string];

/** What is wrong with one id's entry (not its reason), each as [path, message]. */
function entryProblems(def: FeatureDef, entry: Features[string]): Problem[] {
    const at = ['features', def.id];
    const given = 'appGives' in def;
    const problems: Problem[] = [];
    if (given && entry.state !== 'yes') {
        problems.push([at, 'is the app\'s for every game: it is "yes"']);
    }
    if (entry.state === 'partial' && entry.note === undefined) {
        problems.push([[...at, 'note'], 'a partial needs a note in words for players']);
    }
    if (entry.state === 'yes' && !def.readFromPack && !given && entry.seen === undefined) {
        problems.push([
            [...at, 'seen'],
            'a yes the pack cannot show needs a "seen" saying where it was looked at, in words for players',
        ]);
    }
    return problems;
}

/** What is wrong with the features and the reasons, each as [path, message]; empty when whole. */
export function featureProblems(
    features: Features,
    reasons: Readonly<Record<string, string>>,
): Problem[] {
    const known = new Set<string>(FEATURE_IDS);
    const problems: Problem[] = Object.keys(features)
        .filter(id => !known.has(id))
        .map((id): Problem => [['features', id], 'is not a feature of the list']);
    const filled = withAppGiven(features);
    for (const def of FEATURE_LIST) {
        const entry = features[def.id];
        if (entry === undefined) {
            if (!(def.id in filled)) problems.push([['features', def.id], 'is required']);
            continue;
        }
        /* spread-ok: at most three problems for one entry */
        problems.push(...entryProblems(def, entry));
        if (entry.state === 'na' && wordCount(reasons[def.id] ?? '') < MIN_REASON_WORDS) {
            problems.push([
                ['notInGameReasons', def.id],
                `is na and needs a reason of at least ${MIN_REASON_WORDS} words`,
            ]);
        }
    }
    for (const id of Object.keys(reasons)) {
        if (features[id]?.state !== 'na') {
            problems.push([['notInGameReasons', id], 'has a reason but the feature is not na']);
        }
    }
    return problems;
}
