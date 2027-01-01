import type { Catalogue, CollectibleSet } from './catalogue/catalogue-schema.js';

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

/**
 * Whether `mabel-plugin validate` refuses a list nobody can open (ITEMS-103, #1403). Off while a
 * pinned plugin still has one: run `mabel-plugin validate` on each pinned plugin's `dist/<id>` (it
 * prints `warning: <pack>: list "<id>" …`), and switch it on, here only, once none do.
 */
export const UNREACHABLE_LISTS_REFUSED = false;

/**
 * The lists a player can open (ITEMS-103): those a counter Items draws opens, and those a row of
 * such a list opens, followed through as far as the rows go.
 */
export function reachableListIds(cat: Catalogue): Set<string> {
    const byId = new Map(cat.collectibles.map(s => [s.id, s]));
    const reached = new Set<string>();
    const queue = [...countersOnItems(cat)].flatMap(id => {
        const set = findCounterChecklist(cat, id);
        return set ? [set.id] : [];
    });
    for (const id of queue) {
        if (reached.has(id)) continue;
        reached.add(id);
        for (const e of byId.get(id)?.entries ?? []) {
            if (e.opens) queue.push(e.opens.checklist);
        }
    }
    return reached;
}

/** Lists that no counter Items draws and no row of an openable list opens (ITEMS-103). */
export function unreachableListProblems(cat: Catalogue): string[] {
    const reached = reachableListIds(cat);
    return cat.collectibles
        .filter(s => !reached.has(s.id))
        .map(
            s =>
                `list "${s.id}" ("${s.title}") can't be opened: no counter that Inventory draws opens it, nor does a row of a list that can be: name it as a counter's \`counter\` or \`opens\`, or as a row's \`opens\``,
        );
}

/** What `validate` says of a game's lists: how many it looked at, and how many can be opened. */
export function listReachLine(cat: Catalogue): string {
    const total = cat.collectibles.length;
    if (total === 0) return 'no lists';
    const reached = reachableListIds(cat);
    const open = cat.collectibles.filter(s => reached.has(s.id)).length;
    return `${total} ${total === 1 ? 'list' : 'lists'}, ${open} can be opened`;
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
