/** Map pin label → local-assets actor token slug (`actors/<slug>.webp`). */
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
