export const RING_MIN_CONTRAST: number;
export function effectiveBackground(layers: readonly string[]): string | null;
export function ringColours(style: {
    outlineStyle: string;
    outlineWidth: string;
    outlineColor: string;
    boxShadow: string;
}): string[];
export function ringProblems(
    controls: readonly {
        name: string;
        ring: readonly string[];
        behind: readonly (readonly string[])[];
    }[],
): string[];
export interface Rect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}
export function ringReach(m: {
    outlineOffset: number;
    outlineWidth: number;
    shadowSpread: number;
}): number;
export function ringOverlapProblems(
    controls: readonly {
        name: string;
        box: Rect;
        reach: number;
        texts: readonly (Rect & { own?: boolean })[];
    }[],
): string[];
export function unmetSubjects(
    measured: readonly { name: string }[],
    required: readonly { what: string; fragment: string }[],
): string[];
