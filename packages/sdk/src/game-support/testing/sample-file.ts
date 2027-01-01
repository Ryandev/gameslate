import { GameSupportSchema } from '../game-support-schema.js';
import { FEATURE_LIST, type FeatureValue } from '../support-features.js';
import { fileFromSupport, parseSupportFile, type SupportFile } from '../support-file-schema.js';
import { parseSupportYaml } from '../yaml.js';
import { SAMPLE_YAML } from './sample-game.js';

/* A made-up record for the support tests, as the move from the sample README's YAML writes it. */

export const sampleFile = (): SupportFile =>
    fileFromSupport(GameSupportSchema.parse(parseSupportYaml(SAMPLE_YAML)));

/** Every id of a group (`map`, `chat`, ...) of the list. */
export const idsOf = (group: string): string[] =>
    FEATURE_LIST.filter(f => f.group === group).map(f => f.id);

/** Every feature of the list in one state (what the app gives every game stays `yes`). */
export const allIn = (state: FeatureValue): Record<string, FeatureValue> =>
    Object.fromEntries(FEATURE_LIST.map(f => [f.id, 'appGives' in f ? 'yes' : state]));

/** What a state needs to be whole: a partial's words and the `seen` of a yes no pack shows (a reason for a `na` is the caller's). */
export function featuresOf(states: Record<string, FeatureValue>) {
    const entries = FEATURE_LIST.map(def => {
        const state = states[def.id] ?? ('appGives' in def ? 'yes' : 'no');
        return [
            def.id,
            {
                state,
                ...(state === 'partial' ? { note: 'Not everywhere' } : {}),
                ...(state === 'yes' && !def.readFromPack && !('appGives' in def)
                    ? { seen: 'a test' }
                    : {}),
            },
        ] as const;
    });
    return { features: Object.fromEntries(entries) };
}

/** A copy of the sample record with each named feature set (the rest `no`), read back through the
 * schema; `extra` is merged over the JSON before it is read. */
export function withFeatures(
    changes: Record<string, FeatureValue>,
    extra: Record<string, unknown> = {},
): SupportFile {
    const base = sampleFile();
    const { features } = featuresOf(changes);
    return parseSupportFile(JSON.stringify({ ...base, features, notInGameReasons: {}, ...extra }));
}
