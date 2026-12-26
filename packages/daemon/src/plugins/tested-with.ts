import { compareVersions } from '@gameslate/sdk';

const PLAIN_VERSION = /^\d+\.\d+\.\d+$/;

/**
 * Whether Settings → Plugins marks a plugin "not tested with this version" (SETTINGS-150): only
 * where the player can do something about it, which is updating GameSlate to a core the plugin
 * lists. So: it lists a core newer than this one and not this one. A plugin that lists none, or
 * only older cores (the author hasn't re-tested), gives the player nothing to act on, and a
 * label that isn't a plain version, or a core that isn't one, can't be compared. The loader still
 * logs every plugin that doesn't list this exact core, for the author (`testedWith`, decided
 * 2026-12-19: exact versions).
 */
export function untestedToSay(testedWith: readonly string[], coreVersion: string): boolean {
    if (!PLAIN_VERSION.test(coreVersion) || testedWith.includes(coreVersion)) return false;
    return testedWith.some(v => PLAIN_VERSION.test(v) && compareVersions(v, coreVersion) > 0);
}
