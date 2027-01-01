import { z } from 'zod';
import { isRealDay, NAME_MAX_CHARS, pictureProblem } from './support-text.js';
import { playerText, textField } from './support-text-schema.js';

/*
 * The proof a mark can carry (docs/specs/game-support.md, SUPPORT-30 to SUPPORT-32): a test, by
 * its file and exact name, or a look, by its day, place, device, who and plugin version.
 */

const realDayField = z.string().refine(isRealDay, 'must be a real day written YYYY-MM-DD');
const versionField = z.string().regex(/^\d+\.\d+\.\d+$/, 'must be a version written x.y.z');

/* a plain path inside the repo: segments of letters, digits, dot, dash, underscore */
const TEST_FILE = /^[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/;

/* what players read, and nothing that points at a picture of a game */
const lookText = () =>
    playerText(NAME_MAX_CHARS).superRefine((text, ctx) => {
        const problem = pictureProblem(text);
        if (problem !== undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
    });

const TestProofSchema = z
    .object({
        kind: z.literal('test'),
        /** where the test lives, from the repo's root */
        file: textField(NAME_MAX_CHARS).refine(
            f =>
                TEST_FILE.test(f) &&
                !f.split('/').includes('..') &&
                pictureProblem(f) === undefined,
            'must be a plain path inside the repo, and not a picture',
        ),
        /** the test's exact name */
        name: textField(NAME_MAX_CHARS),
        /** a test that only runs with the player's own disc: when it last passed, and on which version */
        ranWithPlayersDisc: z
            .object({ date: realDayField, pluginVersion: versionField })
            .strict()
            .optional(),
    })
    .strict();

const LookProofSchema = z
    .object({
        kind: z.literal('look'),
        date: realDayField,
        /** what it was looked at on: which point of the game, which device size */
        on: z.object({ point: lookText(), device: lookText() }).strict(),
        /** who looked: never whoever wrote the feature (the review asks; code cannot know) */
        by: lookText(),
        pluginVersion: versionField,
    })
    .strict();

export const ProofSchema = z.discriminatedUnion('kind', [TestProofSchema, LookProofSchema]);
export type Proof = z.infer<typeof ProofSchema>;
