import { z } from 'zod';
import { isIpLiteral, localNameProblem } from '../host-names.js';

/*
 * A plugin's credits (#32, SETTINGS-53): who made what it is built on, shown on its card in
 * Settings → Plugins and in About. The plugin's author writes every field, so each is hostile
 * (`.claude/rules/security-design.md`): text is one plain line, and a link may only open a public
 * site over https, with nothing in its address but the scheme, host and path. The web re-checks
 * the same schema at its boundary (`PluginViewSchema`) and before it renders a link.
 */

/** The longest credit or plugin name, author included. */
export const CREDIT_NAME_MAX = 80;
/** The longest game title in a plugin's manifest: the stopped line shows it (REPORTS-30). */
export const GAME_TITLE_MAX = 80;
/** The longest "what it's credited for". */
export const CREDIT_FOR_MAX = 160;
/** The longest credit link. */
export const CREDIT_URL_MAX = 300;
/** The longest host a credit link may name: it is shown whole, beside the link. */
export const CREDIT_HOST_MAX = 100;
/** The most credits one plugin lists. */
export const CREDITS_MAX = 40;

/* control, format (bidi and zero-width included), line and paragraph separators */
/** A control, format (bidi, zero-width), line- or paragraph-separator character: never in text
 * GameSlate shows the player as one plain line. */
export const NOT_PLAIN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/** Why `text` isn't one plain line of at most `max` characters, or null: trimmed, non-empty,
 * with no control, format, line- or paragraph-separator characters. */
export function plainTextProblem(text: string, max: number): string | null {
    if (text.length === 0) return 'empty';
    if (text.length > max) return `longer than ${max} characters`;
    if (text !== text.trim()) return 'starts or ends with a space';
    if (NOT_PLAIN.test(text))
        return 'holds a control, format or line-break character (one plain line only)';
    return null;
}

/** A string held to `plainTextProblem`. */
export const plainText = (max: number) =>
    z.string().superRefine((text, ctx) => {
        const problem = plainTextProblem(text, max);
        if (problem) ctx.addIssue({ code: 'custom', message: problem });
    });

/** Why `raw` can't be a credit's link, or null. */
export function creditUrlProblem(raw: string): string | null {
    if (raw.length > CREDIT_URL_MAX) return `a credit URL is at most ${CREDIT_URL_MAX} characters`;
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        /* Recovered: an unparseable URL is the problem this returns. */
        return 'not a URL';
    }
    if (url.protocol !== 'https:') return 'a credit links over https only';
    if (url.username || url.password) return 'a credit URL carries no credentials';
    if (raw.includes('?') || raw.includes('#'))
        return 'a credit URL carries no query (?) or fragment (#)';
    if (url.port) return 'a credit URL names no port';
    /* judged as the browser reads it, so 0x7f.1 is 127.0.0.1 */
    const host = url.hostname;
    if (host.length > CREDIT_HOST_MAX)
        return `a credit URL's host is at most ${CREDIT_HOST_MAX} characters`;
    if (isIpLiteral(host)) return `${host} is an IP address: a credit links to a site by its name`;
    const local = localNameProblem(host);
    if (local) return local;
    /* so the host shown is the one written: a Unicode host must be written in punycode */
    if (url.href !== raw) return `a credit URL is written exactly as ${url.href}`;
    return null;
}

/** The host a credit link is shown with: the URL's own hostname, never decoded from punycode. */
export const creditHost = (url: string): string => new URL(url).hostname;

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
