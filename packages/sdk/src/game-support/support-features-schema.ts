import { z } from 'zod';
import {
    FEATURE_LIST,
    FEATURE_VALUES,
    type FeatureDef,
    type FeatureValue,
} from './support-features.js';
import { findFullFeature, FULL_FEATURE_IDS, FULL_FEATURE_LIST } from './full-list/full-list.js';
import type { FullFeatureDef } from './full-list/feature-def.js';
import { countProblem, FeatureCountSchema } from './support-count-schema.js';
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
        /** how many, of how many, and which are missing (SUPPORT-49); optional, so older records load */
        count: FeatureCountSchema.optional(),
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

/** Which list a record answers whole: absent, the 66 of `FEATURE_LIST`, with any of the full list's
 * other ids beside them; 2, every id of the full list (SUPPORT-45). */
export const FeatureListSchema = z.literal(2);
export type FeatureListVersion = z.infer<typeof FeatureListSchema>;

const OLD_LIST: ReadonlyMap<string, FeatureDef> = new Map(FEATURE_LIST.map(f => [f.id, f]));

/** What is wrong with one id's entry (not its reason), each as [path, message]. */
function entryProblems(def: FullFeatureDef, entry: Features[string]): Problem[] {
    const at = ['features', def.id];
    const given = def.count.kind === 'app';
    const readFromPack = OLD_LIST.get(def.id)?.readFromPack ?? false;
    const problems: Problem[] = [];
    if (given && entry.state !== 'yes') {
        problems.push([at, 'is the app\'s for every game: it is "yes"']);
    }
    if (entry.state === 'partial' && entry.note === undefined) {
        problems.push([[...at, 'note'], 'a partial needs a note in words for players']);
    }
    if (entry.state === 'yes' && !readFromPack && !given && entry.seen === undefined) {
        problems.push([
            [...at, 'seen'],
            'a yes the pack cannot show needs a "seen" saying where it was looked at, in words for players',
        ]);
    }
    return problems;
}

/* a puzzle game has no places to draw: its record marks the whole Map `na`, but for what the app
 * gives, which is always `yes` */
const hasNoMap = (features: Features): boolean =>
    FULL_FEATURE_LIST.every(
        f => f.group !== 'map' || f.count.kind === 'app' || features[f.id]?.state === 'na',
    );

/* A `na` the list never allows, for a record that answers the full list; and one on a part of a
 * feature the game does have (SUPPORT-47), whichever list it answers. */
function notInGameProblems(
    def: FullFeatureDef,
    features: Features,
    list: FeatureListVersion | undefined,
): Problem[] {
    if (features[def.id]?.state !== 'na') return [];
    const at = ['features', def.id];
    if (def.group === 'map' && hasNoMap(features)) return [];
    if (list === 2 && def.notInGame === null) {
        return [[at, 'is never "na": every game could have it, so it is "no"']];
    }
    const whole = def.comesWith;
    if (whole === undefined || features[whole]?.state === 'na') return [];
    return [[at, `is part of ${whole}, so it is "na" only when ${whole} is`]];
}

/** What is wrong with the features and the reasons, each as [path, message]; empty when whole. */
export function featureProblems(
    features: Features,
    reasons: Readonly<Record<string, string>>,
    list?: FeatureListVersion,
): Problem[] {
    const problems: Problem[] = Object.keys(features)
        .filter(id => findFullFeature(id) === undefined)
        .map((id): Problem => [['features', id], 'is not a feature of the list']);
    const filled = withAppGiven(features);
    const asked = new Set<string>(list === 2 ? FULL_FEATURE_IDS : OLD_LIST.keys());
    for (const def of FULL_FEATURE_LIST) {
        const entry = features[def.id];
        if (entry === undefined) {
            if (asked.has(def.id) && !(def.id in filled)) {
                problems.push([['features', def.id], 'is required']);
            }
            continue;
        }
        /* spread-ok: at most four problems for one entry */
        problems.push(...entryProblems(def, entry), ...notInGameProblems(def, features, list));
        const miscounted = countProblem(def, entry, list === 2 || !OLD_LIST.has(def.id));
        if (miscounted !== undefined) problems.push([['features', def.id, 'count'], miscounted]);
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
