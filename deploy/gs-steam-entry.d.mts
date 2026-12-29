export interface ShortcutRange {
    key: string;
    exe: string;
    body: Buffer;
}
export interface SteamEntry {
    command: string;
    name: string;
    home: string;
    /** the folder of its pictures */
    art: string;
}
export function scanShortcuts(buf: Buffer): { head: Buffer; entries: ShortcutRange[] };
export function entryBody(entry: SteamEntry): Buffer;
export function withEntry(buf: Buffer, entry: SteamEntry): Buffer | null;
export function withoutEntry(buf: Buffer, command: string): Buffer | null;
export function checkOthersKept(before: Buffer, after: Buffer, command: string): void;
export function steamRuns(procRoot: string, uid: number): boolean;
export function shortcutFiles(home: string): string[];
export function changeFile(
    link: string,
    change: (buf: Buffer) => Buffer | null,
    deps: { command: string; assertSteamClosed: () => void },
): boolean;
export function run(
    args: string[],
    deps: { home: string; procRoot: string; uid: number; say: (line: string) => void },
): number;
export function gridNames(command: string, name: string): [file: string, kind: string][];
export function unlinkPictures(grid: string, art: string): void;
export function linkPictures(
    grid: string,
    entry: Pick<SteamEntry, 'command' | 'name' | 'art'>,
): void;
