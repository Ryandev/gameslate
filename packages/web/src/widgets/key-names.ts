/** A run of text, and whether it is one of the names picked out. */
export interface TextRun {
    text: string;
    isName: boolean;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Splits a line where any of `names` appears as a whole word, longest name first (so "Longshot"
 * isn't cut to "Long" by a shorter name), for a text box to colour them as the game does.
 */
export function splitOnNames(text: string, names: readonly string[]): TextRun[] {
    const wanted = [...new Set(names.filter(n => n.trim().length > 1))].sort(
        (a, b) => b.length - a.length,
    );
    if (wanted.length === 0) return [{ text, isName: false }];
    /* the letter or digit before a name is checked by hand: no lookbehind (BROWSER-09) */
    const pattern = new RegExp(`(${wanted.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
    const runs: TextRun[] = [];
    let at = 0;
    for (let m = pattern.exec(text); m !== null; m = pattern.exec(text)) {
        if (/[\p{L}\p{N}]$/u.test(text.slice(Math.max(0, m.index - 2), m.index))) {
            /* inside a word: look again from the next code point */
            pattern.lastIndex = m.index + ((text.codePointAt(m.index) ?? 0) > 0xffff ? 2 : 1);
            continue;
        }
        if (m.index > at) runs.push({ text: text.slice(at, m.index), isName: false });
        runs.push({ text: m[0], isName: true });
        at = m.index + m[0].length;
    }
    if (at < text.length) runs.push({ text: text.slice(at), isName: false });
    return runs;
}
