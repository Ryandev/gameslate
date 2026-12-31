/** The sdk schemas one source file takes as values, each `<file>:<line>: <name>: <advice>` (see live-schemas.mjs). */
export function schemaUseProblems(file: string, text: string): string[];

/** A heading and every sdk schema the live code in `modules` imports as a value, or undefined; only
 * modules inside `baseDir` are read, named relative to it. */
export function findSchemaUses(modules: readonly string[], baseDir: string): string | undefined;
