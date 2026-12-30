export interface SpecFile {
    file: string;
    text: string;
}
export interface SpecTrace {
    defined: Map<string, string>;
    heldBy: Map<string, string[]>;
    unheld: string[];
    unknown: string[];
    duplicated: string[];
    unreadable: string[];
    empty: string[];
}
export const ID_PREFIX: string;
export const SPEC_ID: string;
export function criteriaIn(markdown: string): string[];
export function plannedIn(markdown: string): string[];
export function referencesIn(text: string, prefixes: readonly string[]): string[];
export function traceSpecs(specs: readonly SpecFile[], holders: readonly SpecFile[]): SpecTrace;
export function traceRepo(root: string): SpecTrace & { specFiles: number };
