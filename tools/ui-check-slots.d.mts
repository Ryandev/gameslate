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
export interface TileBox {
    x: number;
    y: number;
    w: number;
    h: number;
}
export function tileProblems(
    tiles: readonly (TileBox & {
        name: string;
        pic: (TileBox & { loaded: boolean }) | null;
        label: TileBox | null;
    })[],
): string[];
export function visitTally(): {
    page(): void;
    noCounters(): void;
    sawCounters(): boolean;
};
export function placeholderPng(px: number): Buffer;
export function idsIn(value: unknown, into?: Set<string>): Set<string>;
