export interface ShortAddress {
    readonly path: string;
    readonly goes: string;
    readonly title: string;
}
export const SHORT: readonly ShortAddress[];
export function renderShortPage(address: ShortAddress): string;
