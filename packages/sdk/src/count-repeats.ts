import type { Catalogue } from './catalogue/catalogue-schema.js';

/* the roles the Inventory tab's vitals bar draws as meters */
const VITAL_ROLES: ReadonlySet<string> = new Set(['health', 'magic']);

/**
 * Counts the Inventory tab would show twice: a counter both in the counter row and in a
 * counters layout, in two counters layouts, or a health or magic counter (the vitals bar's) in a
 * counters layout too. Warnings, not problems: 22 packs repeated one when this was added
 * (2026-12-15), and the maintainer asked for existing ones to be flagged, not failed (ITEMS-26).
 */
export function repeatedCountWarnings(cat: Catalogue): string[] {
    const row = new Set(
        (cat.counterRow ?? []).flatMap(c => (c.kind === 'count' ? [c.counter] : [])),
    );
    const vitals = new Set(
        cat.counters.filter(c => c.role !== undefined && VITAL_ROLES.has(c.role)).map(c => c.id),
    );
    const shownIn = new Map<string, string>();
    const warnings: string[] = [];
    for (const layout of cat.inventoryLayouts) {
        if (layout.kind !== 'counters') continue;
        for (const id of layout.counters) {
            if (row.has(id))
                warnings.push(`counter "${id}" is in the counter row and in layout ${layout.id}`);
            if (vitals.has(id))
                warnings.push(`counter "${id}" is in the vitals bar and in layout ${layout.id}`);
            const earlier = shownIn.get(id);
            if (earlier !== undefined)
                warnings.push(`counter "${id}" is in layouts ${earlier} and ${layout.id}`);
            else shownIn.set(id, layout.id);
        }
    }
    return warnings;
}
