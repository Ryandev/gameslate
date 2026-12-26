export const HEAD_BYTES: number;
export const ALLOWED: RegExp[];
export function sniffBinary(head: Uint8Array): string | undefined;
export function findBinaries(root: string, paths: string[]): { path: string; kind: string }[];
