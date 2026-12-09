export interface SlotBox {
    x: number;
    y: number;
    w: number;
    h: number;
    inside: boolean;
}
export function slotProblems(
    grids: readonly { wide: boolean; slots: readonly SlotBox[] }[],
): string[];
export function placeholderPng(px: number): Buffer;
export function idsIn(value: unknown, into?: Set<string>): Set<string>;
