/** A part of a release's notes, each only ever text (UPDATES-19). */
export type NotesBlock =
    { kind: 'heading' | 'paragraph'; text: string } | { kind: 'bullets'; items: string[] };

/**
 * A release's notes as its tag's message has them (`tools/release-notes.mjs`, `plainText`), line by line: an
 * area's name alone with its colon is a heading, "- " begins a bullet, and any other line is a paragraph, so
 * a text of another form is still shown whole (UPDATES-42).
 */
export function notesBlocks(notes: string): NotesBlock[] {
    const blocks: NotesBlock[] = [];
    for (const line of notes.split('\n').map(each => each.trim())) {
        if (line === '') continue;
        const bullet = /^[-*•]\s+(.+)$/.exec(line)?.[1];
        const heading = /^(.*\S)\s*:$/.exec(line)?.[1];
        const last = blocks.at(-1);
        if (bullet !== undefined && last?.kind === 'bullets') last.items.push(bullet);
        else if (bullet !== undefined) blocks.push({ kind: 'bullets', items: [bullet] });
        else if (heading !== undefined) blocks.push({ kind: 'heading', text: heading });
        else blocks.push({ kind: 'paragraph', text: line });
    }
    return blocks;
}
