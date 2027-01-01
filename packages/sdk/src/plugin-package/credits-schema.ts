import { z } from 'zod';
import {
    CREDITS_MAX,
    CREDIT_FOR_MAX,
    CREDIT_NAME_MAX,
    creditUrlProblem,
    plainTextProblem,
} from './credits.js';

/** A string held to `plainTextProblem`. */
export const plainText = (max: number) =>
    z.string().superRefine((text, ctx) => {
        const problem = plainTextProblem(text, max);
        if (problem) ctx.addIssue({ code: 'custom', message: problem });
    });

const CreditUrl = z.string().superRefine((raw, ctx) => {
    const problem = creditUrlProblem(raw);
    if (problem) ctx.addIssue({ code: 'custom', message: problem });
});

export const PluginCreditSchema = z
    .object({
        name: plainText(CREDIT_NAME_MAX),
        /** what it is credited for */
        for: plainText(CREDIT_FOR_MAX),
        url: CreditUrl.optional(),
    })
    .strict();
export type PluginCredit = z.infer<typeof PluginCreditSchema>;

export const PluginCreditsSchema = z.array(PluginCreditSchema).max(CREDITS_MAX);

/* the text alone, its link (and any other key) set aside */
const CreditTextSchema = PluginCreditSchema.pick({ name: true, for: true }).strip();

/**
 * The credits a screen shows from what arrived (the web's boundary, `PluginViewSchema`), one
 * credit at a time, so one bad credit doesn't take the plugin list with it (decided 2026-12-14,
 * #32 review): a credit whose link fails the rule is kept as plain text without it; one whose
 * text fails is dropped; past the 40th none is shown. What isn't a list is left for the schema
 * to refuse.
 */
export function shownCredits(raw: unknown): unknown {
    if (!Array.isArray(raw)) return raw;
    const shown: PluginCredit[] = [];
    for (const item of raw) {
        const whole = PluginCreditSchema.safeParse(item);
        if (whole.success) shown.push(whole.data);
        else {
            const text = CreditTextSchema.safeParse(item);
            if (text.success) shown.push(text.data);
        }
    }
    return shown.slice(0, CREDITS_MAX);
}

/** The author a screen shows: null when what arrived isn't one plain line. */
export const shownAuthor = (raw: unknown): unknown =>
    plainText(CREDIT_NAME_MAX).safeParse(raw).success ? raw : null;
