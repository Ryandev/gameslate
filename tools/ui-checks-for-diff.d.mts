export interface DiffFiles {
    exists(path: string): boolean;
    read(path: string): string;
}
export function importsOf(source: string): string[];
export function closureOf(script: string, files: DiffFiles): Set<string>;
export function checksForDiff(changed: string[], files: DiffFiles, checks?: string[]): string[];
export function opensWebkit(check: string, files: DiffFiles): boolean;
