/*
 * The lists a player has opened one from another (ITEMS-85 to ITEMS-88): the first at the
 * bottom, the one in view last.
 */

/**
 * `id` opens from the list in view. A list already in the stack is gone back to, not stacked
 * again: two lists that open each other never pile up (ITEMS-88).
 */
export function openList(stack: readonly string[], id: string): string[] {
    const at = stack.indexOf(id);
    return at === -1 ? [...stack, id] : stack.slice(0, at + 1);
}

/** Back from the list in view to the one it came from; the first list has none to go back to. */
export function backFrom(stack: readonly string[]): string[] {
    return stack.length > 1 ? stack.slice(0, -1) : [...stack];
}
