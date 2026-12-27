import {
    HEADER_ONLY_REFUSED_FROM,
    PREVIOUS_SDK_API,
    buildPin,
    guard,
    type BuildPin,
    type PermissionContext,
    type PluginManifest,
} from '@gameslate/sdk';
import { PLATFORMS, currentOs, type GamePlugin, type Platform } from '@gameslate/sources';

/*
 * What the player agreed a plugin may read, as its manifest lists it, beside the memory source
 * that reads it (SETTINGS-47..48): each build the source matches, pinned as a program (its build
 * id) or a game image (its header id and sha1). Matching (process-match.ts) reads only builds
 * pinned this way.
 */

/** A memory source with the builds its game's manifest entry lists, by build id. */
export interface PinnedSource extends GamePlugin {
    readonly pins: ReadonlyMap<string, BuildPin>;
    /** the plugin this source came from, set by the loader */
    readonly pluginId?: string;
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
        return { ...source, pins: new Map(game.builds.map(b => [b.id, buildPin(b)])) };
    });
}

/** The titles of a contract-4 plugin's games it reads inside an emulator, whose builds can't
 * carry a sha1, so they are read by their header only (SETTINGS-50). Which builds are images is
 * the platforms' to say. */
export function headerOnlyGames(
    manifest: PluginManifest,
    platforms: readonly Pick<Platform, 'ownsBuildId'>[],
): string[] {
    if (manifest.sdkApi !== PREVIOUS_SDK_API) return [];
    return manifest.games
        .filter(g =>
            (g.builds ?? []).some(
                b => buildPin(b).kind === 'unsaid' && platforms.some(p => p.ownsBuildId(b.id)),
            ),
        )
        .map(g => g.title);
}

/** The card's and the journal's words for `headerOnlyGames` (SETTINGS-50). */
export function headerOnlyWarning(titles: readonly string[]): string | null {
    if (titles.length === 0) return null;
    return `Reads ${titles.join(', ')} by its header only: update the plugin to pin the exact image. GameSlate stops loading it at plugin contract ${HEADER_ONLY_REFUSED_FROM}.`;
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

/** For the permissions a player confirms: a contract-4 build with a console's id form is read by
 * its header only (SETTINGS-50), and how a game is read depends on the PC's system (SETTINGS-173). */
export const permissionContextFor = (windows: () => boolean): PermissionContext => ({
    readByHeader: id => PLATFORMS.some(p => p.ownsBuildId(id)),
    windows,
});

export const PERMISSION_CONTEXT: PermissionContext = permissionContextFor(pcIsWindows);

/** Why a plugin's card says it needs an update (SETTINGS-50). */
export function updateNotices(manifest: PluginManifest): string[] {
    const warning = headerOnlyWarning(headerOnlyGames(manifest, PLATFORMS));
    return warning ? [warning] : [];
}
