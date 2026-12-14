export type VdfValue = string | number | bigint | VdfMap;
export interface VdfMap {
    [key: string]: VdfValue;
}
export interface Shortcut {
    appId: number;
    name: string;
    exe: string;
    startDir: string;
    launchOptions: string;
}
export function parseBinaryVdf(buf: Buffer): VdfMap;
export function readShortcuts(buf: Buffer): Shortcut[];
export function shortcutGameId(appId: number): string;
export function shortcutCommand(shortcut: Shortcut): { cwd: string; command: string };
export function runCli(args: string[], home: string): string;
