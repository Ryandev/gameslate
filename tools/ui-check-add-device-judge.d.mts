export const MIN_QR_PX: number;
type Size = { width: number; height: number };
export function qrProblems(qr: Size | null): string[];
export function addPageProblems(
    m: {
        viewHeight: number;
        qr: Size | null;
        parts: { name: string; bottom: number; shown: number }[];
        boxes: number;
        wide: number;
        spills: string[];
    },
    whole: readonly string[],
): string[];
export function focusProblems(
    what: string,
    wanted: string,
    m: { name: string; ring: { style: string; width: number } },
): string[];
export function helpLinkProblems(m: (Size & { corners: string[] }) | null): string[];
export function renameProblems(
    m: { textPx: number; controls: { name: string; height: number }[] } | null,
): string[];
