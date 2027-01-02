export interface PluginNow {
    id: string;
    version: string;
    /** what this Mabel's newer pin asks for that wasn't accepted yet */
    pinAsks: { key: string; label: string }[];
    /** the keys of the files the version in use lists */
    reads: string[];
    waiting: { version: string; automatic: boolean } | null;
    /** it is updated with Mabel alone, so GitHub isn't asked about it (PLUGINS-102) */
    withMabel?: boolean;
}
export function fileAskKey(grant: {
    folder: string;
    pattern: string;
    folderNames?: 'wide' | undefined;
}): string;
export function fileKeysOf(asks: { key: string }[]): string[];
export interface ManifestPart {
    id: string;
    version: string;
    assets?: unknown;
    games: {
        id: string;
        inputs?: {
            folders: string[];
            files?: string[];
            extensions?: string[];
            subfolders?: string[];
        }[];
        downloads?: { url: string; sha256: string }[];
        builds?: { id: string; name: string; kind?: string; gameCodeSha1?: string[] }[];
    }[];
}
export function consentsIn(manifest: ManifestPart): Set<string>;
export function addedConsents(older: ManifestPart, newer: ManifestPart): string[];
export function firstCheck(seen: {
    before: ManifestPart[];
    after: PluginNow[];
    pins: ManifestPart[];
}): {
    arrived: string[];
    waits: string[];
    wrong: string[];
};
export function behindTheList(
    plugins: Pick<PluginNow, 'id' | 'version'>[],
    pins: Pick<ManifestPart, 'id' | 'version'>[],
): string[];
export function namedNewest(
    requests: { pathname: string }[],
    repos: { id: string; repo: string }[],
): Record<string, string>;
type PluginOnADay = Pick<PluginNow, 'id' | 'version' | 'waiting' | 'withMabel'>;
export function aDayOn(seen: {
    before: PluginOnADay[];
    after: PluginOnADay[];
    named: Record<string, string>;
    withdrawn?: Record<string, string[]>;
    byHash?: string[];
}): { came: string[]; startedAgain: string[]; wrong: string[] };
export function asIfOff<Installed extends { plugins: object }, Checks extends object>(
    saved: { installed: Installed; checks: Checks },
    byMs: number,
): { installed: Installed; checks: Checks };
