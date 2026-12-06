/** One source file's problems, each `<file>:<line>: <what>` (see spread-limit.mjs). */
export function spreadProblems(file: string, text: string): string[];

/** A heading and every problem when the plugin code in `modules` calls with an unbounded
 * argument count, or undefined; files are named relative to `baseDir`. */
export function findUnboundedCalls(modules: readonly string[], baseDir: string): string | undefined;
