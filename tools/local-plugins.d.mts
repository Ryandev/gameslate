export function localPluginDirs(value: string | undefined): string[];
export function readBuild(dir: string): { id: string; version: string; at: string };
export function notInstalled(dirs: readonly string[], outRoot: string): string | undefined;
export function packLocalPlugins(dirs: readonly string[]): {
    builds: { id: string; version: string }[];
    plugins: import('./remote-check-plugins.mjs').SentPlugin[];
    text: string;
};
export function installLocalPlugins(
    dirs: readonly string[],
    outRoot: string,
    log: (line: string) => void,
): string[];
