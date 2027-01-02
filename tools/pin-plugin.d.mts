export interface PluginPin {
    id: string;
    repo: string;
    version: string;
    url: string;
    sha256: string;
    /** versions and zip hashes the core takes back (PLUGINS-99) */
    withdrawn?: { versions: string[]; sha256: string[] };
}
export interface PluginLock {
    plugins: PluginPin[];
}
export const FIRST_HINT: string;
export function lockEntry(lock: PluginLock, id: string, hintFirst?: string): PluginPin;
export function releaseZip(assetNames: readonly string[], id: string, version: string): string;
export function statedSha256(shaFileText: string): string;
export function pinnedLock(
    lock: PluginLock,
    release: { id: string; version: string; zipBytes: Uint8Array; shaFileText: string },
): PluginLock;
export function manifestCopy(
    manifestText: string,
    release: { id: string; version: string },
): string;
export function requireLicence(
    entryNames: readonly string[],
    release: { id: string; version: string },
): void;
export interface Pin {
    id: string;
    version: string;
    /** the repo, for a plugin the lock doesn't hold yet (RELPLUG-14) */
    first?: string;
}
export function parsePins(argv: readonly string[]): Pin[];
export function parseFirst(given: string, usage: string): [string, string];
export function withFirstEntries(lock: PluginLock, pins: readonly Pin[]): PluginLock;
export function requireManifest(
    entryNames: readonly string[],
    release: { id: string; version: string },
): void;
export interface PluginRelease {
    id: string;
    version: string;
    zipBytes: Uint8Array;
    shaFileText: string;
    entryNames: readonly string[];
    manifestText: string;
}
export function pinnedFiles(
    lock: PluginLock,
    releases: readonly PluginRelease[],
    copyOf: (id: string) => string | undefined,
): { lock: PluginLock; copies: Record<string, string>; index: string };
export function pinAll(
    argv: readonly string[],
    io?: {
        download: (repo: string, pin: { id: string; version: string }) => PluginRelease;
        read: (file: string) => string | undefined;
        write: (file: string, text: string) => void;
    },
): string[];
