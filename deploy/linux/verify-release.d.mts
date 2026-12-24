export const SIGNED_KINDS: { readonly statement: string; readonly manifest: string };
export const PRODUCT: string;
export const MAX_MANIFEST_BYTES: number;
export const SIGNED_FILES: readonly string[];
export const SIGNED_FOLDERS: readonly string[];
export const TAG_COPIES: Readonly<Record<string, string>>;
export function classify(rel: string): 'signed' | 'tag' | 'inert' | null;
export function verifyRelease(args: {
    rootText: string;
    releaseDir: string;
    stage: string;
    rawDir: string;
    tag: string;
    nowMs: number;
}): { version: string; files: number };
