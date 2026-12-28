export function localPluginDirs(value: string | undefined): string[];
export function packLocalPlugins(dirs: readonly string[]): { names: string[]; text: string };
export function installLocalPlugins(
    dirs: readonly string[],
    outRoot: string,
    log: (line: string) => void,
): string[];
