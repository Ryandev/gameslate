/** The value at a dotted path (`collectibleSets.gs`), as a set's `localSource.key` names one in its
 * file; undefined when nothing is there. */
export function readPath(root: unknown, dotted: string): unknown {
    let cur: unknown = root;
    for (const part of dotted.split('.')) {
        if (typeof cur !== 'object' || cur === null || !(part in cur)) return undefined;
        const next: unknown = Reflect.get(cur, part);
        cur = next;
    }
    return cur;
}
