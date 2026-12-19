export const GAME: string;
export const DEMO_PLUGIN: string;
export const DEMO_INPUTS: Array<{ name: string; path: string }>;
export function routePaths(gameId: string, files: string[]): string[];
export function listFiles(dir: string, rel?: string): string[];
export function leaks(
    text: string,
    hostnames: string[],
    homeDirs: string[],
    userNames?: string[],
): string[];
export function demoPluginList(body: string, pluginId?: string): string;
export function orderedOpening(
    seen: Map<string, Record<string, unknown>>,
): Array<Record<string, unknown>>;
export function writeSnapshot(
    data: unknown,
    out: string,
    who: { hostnames: string[]; userNames: string[]; homeDirs: string[] },
): void;
