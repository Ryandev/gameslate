export function newGameState(
    gameId: string,
    parts: { counterIds: string[]; placeIds: string[]; difficulties: string[] },
): { type: string; gameId: string; state: Record<string, unknown> };
export function openDaemonEnv(options: {
    callers: Record<string, string | undefined>;
    home: string;
    port: number;
    socket: string;
    plugins: string;
    localAssetsDir: string | undefined;
    webDir: string;
}): Record<string, string | undefined>;
export function startOpenDaemon(options: {
    root: string;
    plugin: string;
    port: number;
    pluginDir?: string;
    localAssetsDir?: string;
    homeDir?: string;
    refuseLinks?: boolean;
    onStarting?: (stop: () => Promise<void>, force: () => void) => void;
}): Promise<{
    url: string;
    play: (gameId: string, frame?: object) => Promise<void>;
    problems: () => Promise<ListedProblem[]>;
    stop: () => Promise<void>;
}>;
export interface ListedProblem {
    id: number;
    kind?: string;
    text: string;
}
export function problemsAt(url: string): Promise<ListedProblem[]>;
