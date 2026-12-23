/**
 * What a label names, for the chest rule: the label without a bracketed part, and without what
 * follows a colon ("Chest: Tonic" names a chest, whose contents come after).
 */
function labelHead(lower: string): string {
    return lower
        .replace(/\([^)]*\)/g, '')
        .split(':')[0]!
        .trim();
}

/**
 * A map pin's or live actor's label → its actor key: the name of its picture
 * (`local-assets/<game>/actors/<key>.webp`) and of its facts in the pack's `actorNotes` file
 * (MAP-20). A plugin files both under this key, so it imports this rather than spelling its own.
 * Every chest shares the key `chest` (a boss key chest `boss_chest`), but only a label whose name
 * ENDS in "chest" is one: a person such as the Treasure Chest Man keeps their own key (#279).
 */
export function actorLabelToSlug(label: string): string {
    const lower = label.toLowerCase().trim();
    const head = labelHead(lower);
    if (/\bboss key chest$/.test(head)) return 'boss_chest';
    if (/\bchest$/.test(head)) return 'chest';
    return lower
        .replace(/\([^)]*\)/g, '')
        .replace(/['’.]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}
