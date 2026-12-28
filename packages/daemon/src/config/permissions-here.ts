import {
    addedPermissions,
    pluginPermissions,
    type GameBuild,
    type PluginManifest,
    type PluginPermission,
} from '@gameslate/sdk';
import { PERMISSION_CONTEXT } from './build-pins.js';

/** A plain Windows program: a build that WRITES `kind: "program"`, is named `*.exe` (any case) and
 * has no `gameCodeSha1`. Only for that is the id the program itself, so an Allow by id covers it.
 * A permission key holds the pin and the kind where an Allow holds only build ids, so anything
 * with a pin, or with no kind written (an image, a contract-4 emulator game), must still ask
 * (SETTINGS-650). */
const isPlainWindowsProgram = (build: GameBuild): boolean =>
    build.kind === 'program' && build.gameCodeSha1 === undefined && /\.exe$/i.test(build.name);

/** What `manifest` asks for that `accepted` didn't have, as this PC would read it (SETTINGS-650):
 * on a PC that is not Windows a plain Windows program is left out, as it is only read where
 * programs are found running, and asks for itself at its first start.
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
            ...(g.builds ? { builds: g.builds.filter(b => !isPlainWindowsProgram(b)) } : {}),
        })),
    };
    return addedPermissions(accepted, pluginPermissions(readHere, PERMISSION_CONTEXT));
}
