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
export function lockEntry(lock: PluginLock, id: string): PluginPin;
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
export function parsePins(argv: readonly string[]): { id: string; version: string }[];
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
