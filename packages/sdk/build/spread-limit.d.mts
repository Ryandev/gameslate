/** One source file's problems, each `<file>:<line>: <what>` (see spread-limit.mjs). */
export function spreadProblems(file: string, text: string): string[];

/** Throws, listing every problem, when the plugin code in `modules` calls with an unbounded
 * argument count; files are named relative to `baseDir`. */
export function checkSpreadLimit(modules: readonly string[], baseDir: string): void;
