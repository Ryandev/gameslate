import {
    addedPermissions,
    pluginPermissions,
    type PluginManifest,
    type PluginPermission,
} from '@gameslate/sdk';
import { isWindowsProgram } from '../attach/consent-decision.js';
import { PERMISSION_CONTEXT } from './build-pins.js';

/** What `manifest` asks for that `accepted` didn't have, as this PC would read it (SETTINGS-650):
 * on a PC that is not Windows a Windows program (a program build named `*.exe`) is left out, as
 * it is only read where programs are found running, and asks for itself at its first start.
 * Every place that says an update wants a new permission goes through here, so none of the four
 * (the installer's self-install, the Plugins list, Settings, a GameSlate update's ask) can
 * differ. */
export function addedHere(
    accepted: readonly PluginPermission[],
    manifest: PluginManifest,
): PluginPermission[] {
    if (PERMISSION_CONTEXT.windows?.() === true)
        return addedPermissions(accepted, pluginPermissions(manifest, PERMISSION_CONTEXT));
    const readHere: PluginManifest = {
        ...manifest,
        games: manifest.games.map(g => ({
            ...g,
            ...(g.builds ? { builds: g.builds.filter(b => !isWindowsProgram(b)) } : {}),
        })),
    };
    return addedPermissions(accepted, pluginPermissions(readHere, PERMISSION_CONTEXT));
}
