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
