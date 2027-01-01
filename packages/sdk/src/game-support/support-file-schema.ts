import { z } from 'zod';
import type { GameSupport } from './game-support-schema.js';
import { FEATURE_LIST } from './support-features.js';
import type { FeatureValue } from './support-features.js';
import {
    FeatureListSchema,
    featureProblems,
    FeaturesSchema,
    withAppGiven,
} from './support-features-schema.js';
import type { Features } from './support-features-schema.js';
import { statesFromFlags } from './support-legacy.js';
import { supportFacts, SupportVerificationSchema } from './support-shape-schema.js';
import { NAME_MAX_CHARS, REASON_MAX_CHARS } from './support-text.js';
import { playerText, textField } from './support-text-schema.js';
import { FIRST_PLAYTHROUGH_DAY, MOVED_SEEN, linkProblem, realDay, rowKey } from './support-file.js';

const PlaythroughSchema = z
    .object({
        /** the day a person finished the game with Mabel beside them (YYYY-MM-DD) */
        date: z
            .string()
            .refine(realDay, 'must be a real day written YYYY-MM-DD')
            .refine(
                day => day >= FIRST_PLAYTHROUGH_DAY,
                `must not be before ${FIRST_PLAYTHROUGH_DAY}`,
            ),
    })
    .strict();

export const SupportLinkSchema = z.object({
    label: textField(NAME_MAX_CHARS),
    /** the official page of the port or the emulator */
    url: z.string().superRefine((url, ctx) => {
        const problem = linkProblem(url);
        if (problem !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
    }),
});

export const TestedRowSchema = z
    .object({
        version: textField(NAME_MAX_CHARS),
        system: z.enum(['linux', 'windows']),
        /** what the game runs in: RetroArch and its core, RPCS3… */
        runsIn: textField(NAME_MAX_CHARS),
        how: SupportVerificationSchema,
        testedBy: z.enum(['human', 'AI']),
    })
    .superRefine((row, ctx) => {
        /* `live_played` alone doesn't say who played; human may only sit on it */
        if (row.testedBy === 'human' && row.how !== 'live_played') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['testedBy'],
                message: `"human" needs how "live_played" (a person played it), not "${row.how}"`,
            });
        }
    });

const TestedSchema = z.array(TestedRowSchema).superRefine((rows, ctx) => {
    const seen = new Set<string>();
    rows.forEach((row, index) => {
        if (seen.has(rowKey(row))) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: [index],
                message: `version "${row.version}" on ${row.system} in ${row.runsIn} already has a row`,
            });
        }
        seen.add(rowKey(row));
    });
});

/* the field exists and stays empty: no screenshot of a commercial game is committed anywhere, so
 * not one element is read (SUPPORT-07) */
const PicturesSchema = z.array(
    z.never({ message: 'must stay empty: no picture of a game is committed' }),
);

const record = () => {
    const facts = supportFacts();
    return z
        .object({
            ...facts,
            /** what to call the game on a page (Ship of Harkinian, not Ocarina of Time) */
            displayName: textField(NAME_MAX_CHARS).optional(),
            links: z.array(SupportLinkSchema).default([]),
            /** 2: `features` answers every id of the full list (SUPPORT-45) */
            featureList: FeatureListSchema.optional(),
            /** every feature of the list, by id (support-features.ts, full-list/) */
            features: FeaturesSchema,
            tested: TestedSchema.optional(),
            pictures: PicturesSchema.default([]),
            /** why each `na` is so, by the feature's id */
            notInGameReasons: z.record(z.string(), playerText(REASON_MAX_CHARS)).default({}),
            /** absent: nobody has played it through, and the stars stop at 4.5 */
            playthrough: PlaythroughSchema.optional(),
        })
        .strict();
};

export const SupportFileSchema = record()
    .superRefine((file, ctx) => {
        const { features, notInGameReasons, featureList } = file;
        for (const [path, message] of featureProblems(features, notInGameReasons, featureList)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
        }
    })
    .transform(file => ({ ...file, features: withAppGiven(file.features) }));
export type SupportFile = z.infer<typeof SupportFileSchema>;

/** Reads a `support.json`'s text, naming every field that is wrong. */
export function parseSupportFile(text: string): SupportFile {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch (error) {
        throw new Error(
            `support.json is not JSON: ${error instanceof Error ? error.message : String(error)}`,
            { cause: error },
        );
    }
    const parsed = SupportFileSchema.safeParse(value);
    if (!parsed.success) {
        const issues = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw new Error(`invalid support.json: ${issues}`);
    }
    return parsed.data;
}

/** The README YAML as a record: each flag's id is `yes` (true) or `no` (false), with a `seen` where
 * the pack cannot show it; every other id starts as `no`. A `partial` has an empty note, which only
 * this function writes (SUPPORT-26): the YAML never said what is there. */
export function fileFromSupport(support: GameSupport): SupportFile {
    const states = statesFromFlags(support);
    const features: Features = Object.fromEntries(
        FEATURE_LIST.map(def => {
            const state: FeatureValue = 'appGives' in def ? 'yes' : (states.get(def.id) ?? 'no');
            const seen = state === 'yes' && !def.readFromPack && !('appGives' in def);
            /* the schema wants a note on a partial: a stand-in now, emptied below */
            return [
                def.id,
                {
                    state,
                    ...(state === 'partial' ? { note: 'to be filled in' } : {}),
                    ...(seen ? { seen: MOVED_SEEN } : {}),
                },
            ];
        }),
    );
    const parsed = SupportFileSchema.parse({
        gameId: support.gameId,
        title: support.title,
        builds: support.builds,
        map: {
            status: support.map.status,
            assetSource: support.map.assetSource,
            geometry: support.map.geometry,
            layers: support.map.layers,
            actors: support.map.actors,
        },
        vitals: support.panels.vitals,
        icons: support.panels.inventory.icons,
        reference: support.panels.reference,
        features,
    });
    return {
        ...parsed,
        features: Object.fromEntries(
            Object.entries(parsed.features).map(([id, entry]) => [
                id,
                entry.state === 'partial' ? { ...entry, note: '' } : entry,
            ]),
        ),
    };
}
