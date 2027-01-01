/* The matcher for names in text (SPOILERS-07, -27, -28, -87): which names a text holds, apart from
 * which names a level keeps back (spoilers.ts). */

/** Shortest name matched: a two-letter name ("Up") would match half the guide's sentences. */
const MIN_NAME_CHARS = 3;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* SPOILERS-27: look-alike apostrophes and quotes are one character to a name: "Kokiri’s Emerald"
 * in a Ref title names the item "Kokiri's Emerald" */
const APOSTROPHES = /[\u2018\u2019\u201A\u201B\u02BC\u02B9\u2032\u0060\u00B4\uFF07]/g;
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB\uFF02]/g;
export const foldQuotes = (text: string) =>
    text.replace(APOSTROPHES, "'").replace(DOUBLE_QUOTES, '"');

/* SPOILERS-28: a leading article is optional: "Tower of the Gods" names the chapter "The Tower
 * of the Gods". Only where two words or more follow it: "The Key" as "Key" would name every
 * "Key Items", and "The Village" every "Kakariko Village". A bare article names nothing. */
const LEADING_ARTICLE = /^(?:the|an?)\s+/iu;
/* "A" and "An" are under MIN_NAME_CHARS already */
const BARE_ARTICLE = /^the$/iu;
const withoutArticle = (name: string) => {
    const rest = name.replace(LEADING_ARTICLE, '');
    return /\s/u.test(rest) ? rest : name;
};

const tidyName = (name: string) => withoutArticle(foldQuotes(name.trim()));
/** A name as `namesMatcher` tells names apart: quotes, a leading article and case left aside. */
export const foldName = (name: string) => tidyName(name).toLowerCase();

const WORD_CHAR = /[\p{L}\p{N}]/u;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;
/** Whether a name may start at `i`: the start of the text, or after a character that isn't a letter or digit. */
function startsAt(text: string, i: number): boolean {
    if (i === 0) return true;
    if (isLowSurrogate(text.charCodeAt(i))) return false;
    const from = isLowSurrogate(text.charCodeAt(i - 1)) && i >= 2 ? i - 2 : i - 1;
    return !WORD_CHAR.test(String.fromCodePoint(text.codePointAt(from) ?? 0));
}

/** The names a matcher can use, longest first, so a longer name wins where one holds another. */
const usableNames = (names: Iterable<string>) =>
    [...new Set([...names].map(tidyName))]
        .filter(n => n.length >= MIN_NAME_CHARS && !BARE_ARTICLE.test(n))
        .sort((a, b) => b.length - a.length);

const WORD_END = '(?![\\p{L}\\p{N}])';
const alternation = (names: readonly string[]) => names.map(escapeRegExp).join('|');

/**
 * Whether a text names one of `names`: a whole-word match, any case, so "Bow" names "the Fairy
 * Bow" but not "Bowser" (SPOILERS-07). Built once per set of names.
 *
 * `shown` are the names that may be shown (SPOILERS-87): a held-back name inside a longer one of
 * them ("Fry pan" in "Thick fry pan") doesn't count, the longest name at a spot deciding. A shown
 * name inside a held-back one still holds, and so does a held-back name standing elsewhere in the
 * text. A name in both lists is held back.
 */
export function namesMatcher(
    names: Iterable<string>,
    shown: Iterable<string> = [],
): (text: string) => boolean {
    const held = usableNames(names);
    if (held.length === 0) return () => false;
    /* the start or one character that isn't a letter or digit, in place of a lookbehind (BROWSER-10) */
    const heldRe = new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${alternation(held)})${WORD_END}`, 'iu');
    const heldSet = new Set(held.map(n => n.toLowerCase()));
    const mayShow = usableNames(shown).filter(n => !heldSet.has(n.toLowerCase()));
    if (mayShow.length === 0) return text => heldRe.test(foldQuotes(text));
    const showSet = new Set(mayShow.map(n => n.toLowerCase()));
    /* the longest name of both lists at one spot, tried only where a word may start */
    const spotRe = new RegExp(
        `(?:${alternation(usableNames([...held, ...mayShow]))})${WORD_END}`,
        'iuy',
    );
    return raw => {
        const text = foldQuotes(raw);
        if (!heldRe.test(text)) return false;
        /* how far the shown names met so far reach: a held name ending inside one doesn't count */
        let shownEnd = -1;
        for (let i = 0; i < text.length; i++) {
            if (!startsAt(text, i)) continue;
            spotRe.lastIndex = i;
            const hit = spotRe.exec(text)?.[0];
            if (hit === undefined) continue;
            const end = i + hit.length;
            /* a spelling the lists don't hold is taken as held back: the safe side of a spoiler */
            if (!showSet.has(hit.toLowerCase())) {
                if (end > shownEnd) return true;
            } else shownEnd = Math.max(shownEnd, end);
        }
        return false;
    };
}
