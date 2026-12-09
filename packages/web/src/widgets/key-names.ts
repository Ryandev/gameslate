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
    const pattern = new RegExp(
        `(?<![\\p{L}\\p{N}])(${wanted.map(escape).join('|')})(?![\\p{L}\\p{N}])`,
        'gu',
    );
    const runs: TextRun[] = [];
    let at = 0;
    for (const m of text.matchAll(pattern)) {
        if (m.index > at) runs.push({ text: text.slice(at, m.index), isName: false });
        runs.push({ text: m[0], isName: true });
        at = m.index + m[0].length;
    }
    if (at < text.length) runs.push({ text: text.slice(at), isName: false });
    return runs;
}
