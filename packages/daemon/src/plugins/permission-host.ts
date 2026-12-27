import type { PluginControl } from './control.js';
import { gameFolderChoices } from '../game-folders/agreed-folders.js';
import type { PermissionHost } from '../attach/permission-writes.js';
import { pausedProblem } from '../attach/consent-posts.js';
import { resolvedFolder } from '../game-folders/game-folders.js';
import type { PluginManifest } from '@gameslate/sdk';
import type { PluginFeature } from './settings.js';

/*
 * What the permission writer asks of the plugin control around it (docs/specs/settings.md,
 * SETTINGS-260): which plugin offers a game, the folders its maps build from, and what to tell the
 * readers once a change has held. Built from the control's own public parts.
 */

/* the folders the cog offers this game's maps to be built from, as the page names them */
function foldersOf(control: PluginControl, gameId: string): readonly string[] {
    const owner = control.ownerOf(gameId);
    const game = owner?.games.find(g => g.id === gameId);
    if (!owner || !game || !control.loadedPlugins().assets.has(gameId)) return [];
    return gameFolderChoices(game, control.opts.gameFolders(), {
        pluginId: owner.id,
        paired: false,
    }).sources.map(s => s.folder);
}

/** The old plugin-wide switch, kept while an older page may be open (SETTINGS-281): it moves every
 * game of the plugin through the one write function. */
export function setPluginFeature(
    control: PluginControl,
    pluginId: string,
    feature: PluginFeature,
    on: boolean,
): string | null {
    const plugin = control.manifests().find(p => p.manifest.id === pluginId);
    if (!plugin) return `no plugin ${pluginId}`;
    /* map building turned on asks first (FILES-11) */
    if (feature === 'assets' && on) {
        const problem = control.filesProblem(plugin.manifest);
        if (problem) return problem;
    }
    const gameIds = plugin.manifest.games.map(g => g.id);
    return feature === 'live'
        ? control.permissions.setPluginLive(pluginId, gameIds, on)
        : control.permissions.setPluginMaps(pluginId, gameIds, on);
}

/** Why a build of `gameId` from `folder` may not start, or null: maps held, the first-time prompt
 * paused, the folder or the game blocked (MAP-83), or the files not yet agreed (SETTINGS-276). */
export function startRefusal(
    control: PluginControl,
    owner: PluginManifest,
    gameId: string,
    folder: string,
): string | null {
    const { blocks, consent } = control.opts;
    if (control.mapsHeld(owner.id)) return 'map building is switched off';
    const paused = pausedProblem(consent, gameId);
    if (paused) return paused;
    const pc = control.opts.gameFolders();
    const blocked = blocks.folderProblem(folder, f => resolvedFolder(f, pc));
    if (blocked) return blocked;
    /* blocked while the folder lookup was awaited, too (MAP-83) */
    if (blocks.gameRefused(gameId)) return 'reading that game is blocked';
    return control.filesProblem(owner, gameId);
}

export function permissionHostOf(control: PluginControl): PermissionHost {
    const { opts } = control;
    return {
        blocks: opts.blocks,
        desk: opts.consent,
        offered: gameId => {
            const owner = control.ownerOf(gameId);
            return owner
                ? { pluginId: owner.id, hasMaps: control.loadedPlugins().assets.has(gameId) }
                : null;
        },
        foldersOf: gameId => foldersOf(control, gameId),
        loadedGames: () =>
            control.manifests().map(p => ({
                pluginId: p.manifest.id,
                gameIds: p.manifest.games.map(g => g.id),
            })),
        foldersKnown: () => opts.gameFolders().buildFoldersProblem === null,
        forgetFolders: gameId => opts.gameFolders().running?.forgetGame(gameId),
        foldersProblem: () => opts.gameFolders().running?.problem() ?? null,
        changed: () => {
            opts.consent?.refresh();
            opts.onLiveSources(control.liveSources(), control.blockedSources());
        },
        log: line => opts.log(line),
    };
}
