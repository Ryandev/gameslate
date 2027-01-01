import type { Catalogue, CollectibleSet } from './catalogue/catalogue.js';

/*
 * Design rule 12 (docs/game-skins.md): every progress count opens what's left. A count a
 * completionist chases (rooms, relics, enemies, spells) opens the checklist of what it counts.
 */

/**
 * The checklist a tap on a counter's card opens: the one it names (`opens`), else the set it
 * totals (the set's `counter`), or none (ITEMS-41).
 */
export function findCounterChecklist(
    cat: Pick<Catalogue, 'counters' | 'collectibles'>,
    counterId: string,
): CollectibleSet | undefined {
    const named = cat.counters.find(c => c.id === counterId)?.opens?.checklist;
    if (named !== undefined) return cat.collectibles.find(s => s.id === named);
    return cat.collectibles.find(s => s.counter === counterId);
}

/** The counters the Items page draws as cards or in its counter row: those a tap can open. */
export function countersOnItems(cat: Catalogue): Set<string> {
    return new Set([
        ...(cat.counterRow ?? []).flatMap(c => (c.kind === 'count' ? [c.counter] : [])),
        ...cat.inventoryLayouts.flatMap(l => (l.kind === 'counters' ? l.counters : [])),
    ]);
}

/**
 * Whether `mabel-plugin validate` refuses a count that opens nothing (ITEMS-80). Off while a
 * pinned plugin still has one: list them with `mabel-plugin validate` on each pinned
 * plugin's `dist/<id>` (it prints `warning: <pack>: counter … opens nothing`), and switch it on,
 * here only, once none do.
 */
export const PROGRESS_COUNTS_REFUSED = false;

/**
 * Counts toward a whole that open nothing (ITEMS-42): a counter the Items page draws, with a
 * maximum, that isn't a vital (`role` health, magic or armor; keys are counted, ITEMS-80), a time,
 * or a quantity held (`amount`), and opens no checklist. Warnings in `mabel-plugin validate`
 * until PROGRESS_COUNTS_REFUSED is switched on; a plugin's pack test asserts none.
 */
export function progressCountProblems(cat: Catalogue): string[] {
    const shown = countersOnItems(cat);
    return cat.counters
        .filter(
            c =>
                shown.has(c.id) &&
                c.max !== undefined &&
                (c.role === undefined || c.role === 'keys') &&
                c.format !== 'duration' &&
                c.format !== 'playtime' &&
                c.amount !== true &&
                findCounterChecklist(cat, c.id) === undefined,
        )
        .map(
            c =>
                `counter "${c.id}" ("${c.label}") counts toward a whole but opens nothing: name the checklist it opens (opens, or a set's counter), or mark it amount`,
        );
}

/* a percent's decimals (ITEMS-37) and the checklist a counter opens (ITEMS-41) */
export function counterProblems(cat: Catalogue): string[] {
    const sets = new Set(cat.collectibles.map(s => s.id));
    return cat.counters.flatMap(c => [
        ...(c.decimals !== undefined && c.format !== 'percent'
            ? [`counter ${c.id}: decimals apply only to a percent`]
            : []),
        ...(c.opens && !sets.has(c.opens.checklist)
            ? [`counter ${c.id}.opens: unknown checklist "${c.opens.checklist}"`]
            : []),
        ...(c.opens && c.amount
            ? [`counter ${c.id}: an amount opens nothing, so it can't name opens`]
            : []),
    ]);
}
