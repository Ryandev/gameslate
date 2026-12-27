export const SECRET: string;
export const MANIFEST: string;
export const LINUX_MANIFEST: string;
export const STATEMENT: string;
export const MAX_MANIFEST_BYTES: number;
export const MIN_STATEMENT_DAYS_LEFT: number;
export const REHEARSAL_NOTES: string;
export function manifestNotes(repoRoot: string, args: string[]): string;
export function tagNotes(repoRoot: string, tag: string): string;
export function buildManifest(repoRoot: string, notes: string): string;
export function buildBoth(repoRoot: string, notes: string): string[];
export function buildLinuxManifest(repoRoot: string, notes: string): string;
export function checkLinuxManifestIsOurs(
    repoRoot: string,
    manifestBytes: Buffer,
    tag: string,
): void;
export function checkManifestIsOurs(repoRoot: string, manifestBytes: Buffer, tag: string): void;
export function signRelease(
    repoRoot: string,
    dir: string,
    release: { env: Record<string, string | undefined>; nowMs: number; tag: string },
): void;
