export const HEAD_BYTES: number;
export const ALLOW_FILE: string;
export type Allowed = { path: string; why: string };
export function readAllowlist(root: string): Allowed[];
export function unusedAllowed(allowed: Allowed[], paths: string[]): Allowed[];
export function sniffBinary(head: Uint8Array): string | undefined;
export function findBinaries(
    root: string,
    paths: string[],
    allowed?: Allowed[],
): { path: string; kind: string }[];
