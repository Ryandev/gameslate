/** What Mabel says it has, before or after an update. */
export interface Snapshot {
    plugins: { id: string; version: string; live: boolean }[];
    main: string;
    devices: { id: string; name: string }[];
    phone: string;
    lan: boolean;
    updatesOn: boolean;
    mapsState: string;
    mapFiles: Record<string, string>;
    donePins: Record<string, string[]>;
}
export function isOlder(later: string, earlier: string): boolean;
export function missingFrom(snapshot: Snapshot): string[];
export function lostBetween(before: Snapshot, after: Snapshot): string[];
export function stuckBecause(status: { kind: string }): string | null;
