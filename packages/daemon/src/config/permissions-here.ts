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

/** The mark a permission key ends with when it accepted the build as a game image (`pinKey`). */
const IMAGE_KEY_END = /@image:[^@]*$/;

/** Whether `accepted` holds this build as a game image: the same id, read as an image. */
const wasAcceptedAsImage = (
    accepted: readonly PluginPermission[],
    gameId: string,
    build: GameBuild,
): boolean => {
    const start = `memory:${gameId}:${build.id}#`;
    return accepted.some(p => p.key.startsWith(start) && IMAGE_KEY_END.test(p.key));
};

/** What `manifest` asks for that `accepted` didn't have, as this PC would read it (SETTINGS-650):
 * a game image read inside an emulator is left out always (SETTINGS-48: an added one asks nothing
 * of an update; the question before it is first read stays), and on a PC that is not Windows a
 * plain Windows program is left out too, as it is only read where programs are found running, and
 * asks for itself at its first start, unless `accepted` held the same build id as an image: an
 * image turned into a program waits, whatever its name (SETTINGS-905).
 * Every place that says an update wants a new permission goes through here, so none of the four
 * (the installer's self-install, the Plugins list, Settings, a Mabel update's ask) can
 * differ. */
export function addedHere(
    accepted: readonly PluginPermission[],
    manifest: PluginManifest,
): PluginPermission[] {
    const windows = PERMISSION_CONTEXT.windows?.() === true;
    const asksAtUpdate = (gameId: string, build: GameBuild): boolean =>
        !isImage(build) &&
        (windows || !isPlainWindowsProgram(build) || wasAcceptedAsImage(accepted, gameId, build));
    const readHere: PluginManifest = {
        ...manifest,
        games: manifest.games.map(g => ({
            ...g,
            ...(g.builds ? { builds: g.builds.filter(b => asksAtUpdate(g.id, b)) } : {}),
        })),
    };
    return addedPermissions(accepted, pluginPermissions(readHere, PERMISSION_CONTEXT));
}
