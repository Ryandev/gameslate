export const SIGNED_KINDS: {
    readonly statement: string;
    readonly manifest: string;
    readonly linuxManifest: string;
};
export const PRODUCT: string;
export const LINUX_PRODUCT: string;
export const MAX_MANIFEST_BYTES: number;
export const SIGNED_FILES: readonly string[];
export const SIGNED_FOLDERS: readonly string[];
export const TAG_COPIES: Readonly<Record<string, string>>;
export function classify(rel: string): 'signed' | 'tag' | 'inert' | null;
export function checkLinuxManifest(args: {
    rootText: string;
    releaseDir: string;
    rawDir: string;
    version: string;
    nowMs: number;
}): { tarball: { name: string; url: string; size: number; sha256: string } };
export function verifySigned(args: {
    rootText: string;
    releaseDir: string;
    rawDir: string;
    tag: string;
    nowMs: number;
}): { version: string };
export function verifyRelease(args: {
    rootText: string;
    releaseDir: string;
    stage: string;
    rawDir: string;
    tag: string;
    nowMs: number;
}): { version: string; files: number };
