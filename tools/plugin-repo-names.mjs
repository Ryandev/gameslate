/*
 * What a plugin repo, and its folder, is called. The repos move one at a time from
 * `Ryandev/gameslate-<id>` to `mabelguide/mabelguide-<id>`, and a folder is renamed before or after
 * its repo, so every tool that finds one takes both names (PCSYNC-12, RELPLUG-08). Drop the old
 * prefix and owner once the last repo and folder have moved.
 */
export const PLUGIN_REPO_PREFIXES = ['gameslate-', 'mabelguide-'];
export const PLUGIN_REPO_OWNERS = ['Ryandev', 'mabelguide'];

/** The `<id>` of a plugin repo's or folder's name, or undefined when it has neither prefix. */
export function pluginNameOf(name) {
    const prefix = PLUGIN_REPO_PREFIXES.find(p => name.startsWith(p));
    return (prefix && name.slice(prefix.length)) || undefined;
}

/** Whether two names are one repo's: equal, or apart only by the prefix. */
export function sameRepoName(a, b) {
    const plugin = pluginNameOf(a);
    return a === b || (plugin !== undefined && plugin === pluginNameOf(b));
}

/** The folder names a repo may be checked out under, its own first. */
export function folderNamesOf(repoName) {
    const plugin = pluginNameOf(repoName);
    if (plugin === undefined) return [repoName];
    const all = PLUGIN_REPO_PREFIXES.map(p => `${p}${plugin}`);
    return [repoName, ...all.filter(n => n !== repoName)];
}

/** `owner/name` of a git remote's url, in any form git gives (https, scp-like, ssh; `.git` or a slash at its end). */
export function repoOfOrigin(url) {
    const [owner = '', name = ''] = url
        .trim()
        .replace(/\/+$/, '')
        .replace(/\.git$/, '')
        .split(/[/:]/)
        .slice(-2);
    return `${owner}/${name}`;
}
