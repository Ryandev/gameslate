export interface Part {
    scope: string;
    part: number;
    parts: number;
}
export const FLOOR_FILE: string;
export const SCOPES: Record<string, string>;
export const PARTS: Record<string, number>;
export function partsToRun(scope: string): Part[];
export function partOf(file: string, parts: number): number;
export function partName(scope: string, part: number): string;
