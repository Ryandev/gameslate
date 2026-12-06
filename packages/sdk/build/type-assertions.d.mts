/** One source file's type assertions, each `<file>:<line>: <what>` (see type-assertions.mjs). */
export function typeAssertionProblems(file: string, text: string): string[];

/** A heading and every type assertion other than `as const` in the plugin code in `modules`, or
 * undefined; files are named relative to `baseDir`. Tests and `.d.ts` files are skipped. */
export function findTypeAssertions(modules: readonly string[], baseDir: string): string | undefined;
