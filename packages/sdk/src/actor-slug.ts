/**
 * A map pin's or live actor's label → its actor key: the name of its picture
 * (`local-assets/<game>/actors/<key>.webp`) and of its facts in the pack's `actorNotes` file
 * (MAP-20). A plugin files both under this key, so it imports this rather than spelling its own.
 */
export function actorLabelToSlug(label: string): string {
    const lower = label.toLowerCase().trim();
    if (lower.includes('boss key chest')) return 'boss_chest';
    if (lower.includes('chest')) return 'chest';
    return lower
        .replace(/\([^)]*\)/g, '')
        .replace(/['’.]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}
