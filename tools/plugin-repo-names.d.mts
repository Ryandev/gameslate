export const PLUGIN_REPO_PREFIXES: readonly string[];
export const PLUGIN_REPO_OWNERS: readonly string[];
export function pluginNameOf(name: string): string | undefined;
export function sameRepoName(a: string, b: string): boolean;
export function folderNamesOf(repoName: string): string[];
