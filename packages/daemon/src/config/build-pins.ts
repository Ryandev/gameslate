import {
    buildPin,
    guard,
    type BuildPin,
    type PermissionContext,
    type PluginManifest,
} from '@mabelguide/sdk';
import { currentOs, type GamePlugin } from '@mabelguide/sources';

/*
 * What the player agreed a plugin may read, as its manifest lists it, beside the memory source
 * that reads it (SETTINGS-47..48): each build the source matches, pinned as a program (its build
 * id) or a game image (its header id and sha1). Matching (process-match.ts) reads only builds
 * pinned this way.
 */

/** A memory source with the builds its game's manifest entry lists, by build id. */
export interface PinnedSource extends GamePlugin {
    readonly pins: ReadonlyMap<string, BuildPin>;
    /** the plugin this source came from: required, so no load path can leave it out (GAMECODE-06) */
    readonly pluginId: string;
    /** true only when the loaded manifest is this release's own for that plugin (WINGAME-02);
     * absent means not pinned: a PC game on Windows is never read through it */
    readonly releasePinned?: boolean;
}

/** `sources` with their game's listed builds; throws for a game the manifest doesn't list, which
 * the load's checks (inspect.ts) refuse first. */
export function pinnedSources(
    manifest: PluginManifest,
    sources: readonly GamePlugin[],
): PinnedSource[] {
    return sources.map(source => {
        const game = manifest.games.find(g => g.id === source.gameId);
        guard(game?.builds, `${manifest.id}'s manifest lists no builds for ${source.gameId}`);
        return {
            ...source,
            pluginId: manifest.id,
            pins: new Map(game.builds.map(b => [b.id, buildPin(b)])),
        };
    });
}

/** Whether this PC is Windows, as the OS the daemon runs says. An OS not picked (a test's host
 * that is neither) is not Windows. */
export function pcIsWindows(): boolean {
    try {
        return currentOs().network.findsRunningGames;
    } catch {
        /* Recovered: no supported OS is picked here, so the PC is not a Windows one */
        return false;
    }
}

/** For the permissions a player confirms: how a game is read depends on the PC's system
 * (SETTINGS-173). */
export const permissionContextFor = (windows: () => boolean): PermissionContext => ({ windows });

export const PERMISSION_CONTEXT: PermissionContext = permissionContextFor(pcIsWindows);
