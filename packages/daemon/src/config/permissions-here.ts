import {
    addedPermissions,
    buildPin,
    pluginPermissions,
    type GameBuild,
    type PluginManifest,
    type PluginPermission,
} from '@mabelguide/sdk';
import { PERMISSION_CONTEXT } from './build-pins.js';

/** A plain Windows program: a build that WRITES `kind: "program"`, is named `*.exe` (any case) and
 * has no `gameCodeSha1`. Only for that is the id the program itself, so an Allow by id covers it.
 * A permission key holds the pin and the kind where an Allow holds only build ids, so anything
 * with a pin, or with no kind written (an image), must still ask
 * (SETTINGS-650). */
const isPlainWindowsProgram = (build: GameBuild): boolean =>
    build.kind === 'program' && build.gameCodeSha1 === undefined && /\.exe$/i.test(build.name);

/** A game image read inside an emulator: a build whose pin is an image. Its update asks for
 * nothing (SETTINGS-48: the maintainer, 2027-01-01), so it is never a permission an update waits for. */
const isImage = (build: GameBuild): boolean => buildPin(build).kind === 'image';

/** What `manifest` asks for that `accepted` didn't have, as this PC would read it (SETTINGS-650):
 * a game image read inside an emulator is left out always (SETTINGS-48: an added one asks nothing
 * of an update; the question before it is first read stays), and on a PC that is not Windows a
 * plain Windows program is left out too, as it is only read where programs are found running, and
 * asks for itself at its first start.
 * Every place that says an update wants a new permission goes through here, so none of the four
 * (the installer's self-install, the Plugins list, Settings, a Mabel update's ask) can
 * differ. */
export function addedHere(
    accepted: readonly PluginPermission[],
    manifest: PluginManifest,
): PluginPermission[] {
    const windows = PERMISSION_CONTEXT.windows?.() === true;
    const asksAtUpdate = (build: GameBuild): boolean =>
        !isImage(build) && (windows || !isPlainWindowsProgram(build));
    const readHere: PluginManifest = {
        ...manifest,
        games: manifest.games.map(g => ({
            ...g,
            ...(g.builds ? { builds: g.builds.filter(asksAtUpdate) } : {}),
        })),
    };
    return addedPermissions(accepted, pluginPermissions(readHere, PERMISSION_CONTEXT));
}
