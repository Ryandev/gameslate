import { readFileSync } from 'node:fs';

/*
 * The core's version, from the root package.json: what the web build and the tests put in as
 * __GAMESLATE_VERSION__ (Settings → About shows it; scripts/bundle-daemon.mjs does the same for
 * the daemon). Throws when the file has none, rather than build a version that isn't one.
 */
export function coreVersion() {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    if (typeof pkg?.version !== 'string' || !pkg.version)
        throw new Error('package.json has no version');
    return pkg.version;
}
