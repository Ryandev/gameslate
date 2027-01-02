/*
 * ITEMS-109: an item's `source` is the loose line at the foot of its card. When a Where line above
 * already says the same place (the guide entry's, or the list row's), the foot says nothing more:
 * the sentence stands once.
 */

/** the words of a sentence, for comparing two of them: no case, no leading "Where", no stops */
function plain(text: string): string {
    return text
        .toLowerCase()
        .replace(/^\s*where\s*[:\-–—]?\s*/, '')
        .replace(/[\s.,;:!]+$/, '')
        .trim();
}

/** `source`, or undefined when one of the drawn Where lines says it (or it says that line) */
export function sourceBeyondWhere(
    source: string | undefined,
    drawnWheres: ReadonlyArray<string | undefined>,
): string | undefined {
    if (!source) return undefined;
    const ours = plain(source);
    const said = drawnWheres.some(where => {
        if (!where) return false;
        const theirs = plain(where);
        return ours === theirs || ours.includes(theirs) || theirs.includes(ours);
    });
    return said || ours === '' ? undefined : source;
}
