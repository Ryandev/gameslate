export interface OutlineMeasure {
    body: { stroke: string; fill: string };
    outlines: { id: string; unused: boolean; stroke: string; width: number; opacity: number }[];
    decor: { stroke: string; opacity: number }[];
}
export function measureOutlines(): OutlineMeasure | null;
export function outlineProblems(m: OutlineMeasure | null): string[];
