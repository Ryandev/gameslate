import type { PluginControl } from './control.js';
import { gameFolderChoices } from '../game-folders/agreed-folders.js';
import type { PermissionHost } from '../attach/permission-writes.js';
import { pausedProblem } from '../attach/consent-posts.js';
import { shownText } from '../attach/consent-facts.js';
import { snapshotFiles } from '../attach/file-snapshot.js';
import { LegacyFiles } from '../attach/legacy-mirror.js';
import { reviewAgain } from './file-grants.js';
import { resolvedFolder } from '../game-folders/game-folders.js';
import type { FileGrant, PluginManifest } from '@gameslate/sdk';
import type { PluginFeature } from './settings.js';
import type { Route } from '../http/routes.js';
import { permissionRoutes } from '../attach/permission-routes.js';
import {
    permissionsListing,
    type OfferedGame,
    type PermissionsListing,
} from '../attach/permission-view.js';

/*
 * What the permission writer asks of the plugin control around it (docs/specs/settings.md,
 * SETTINGS-260): which plugin offers a game, the folders its maps build from, and what to tell the
 * readers once a change has held. Built from the control's own public parts.
 */

/* every file a permission change may write (SETTINGS-284); the old plugins.json is the mirror's (295) */
export const PERMISSION_FILES = [
    'reading-consents.json',
    'game-folders.json',
    'permissions.json',
    'reading-blocks.json',
    'plugins.json',
];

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

function offeredGames(control: PluginControl): OfferedGame[] {
    return control.manifests().flatMap(({ manifest: m }) =>
        m.games.map(g => ({
            pluginId: m.id,
            pluginName: m.name,
            gameId: g.id,
            title: g.title,
            folders: foldersOf(control, g.id),
        })),
    );
}

/** The files question for one game whose permissions were removed, worded for that game. */
export const filesAgainQuestion = (manifest: PluginManifest, gameId: string): string =>
    reviewAgain(shownText(manifest.games.find(g => g.id === gameId)?.title ?? gameId));

/** The player's yes to a plugin's files, for the game the question was asked for: that game's "agree
 * again" mark is cleared and no sibling's (SETTINGS-292). Without a game no mark is cleared. */
export function acceptFiles(
    control: PluginControl,
    answer: { pluginId: string; shown: readonly FileGrant[]; gameId: string | undefined },
): string | null {
    const { pluginId, shown, gameId } = answer;
    const { plugins, hidden } = control.loadedPlugins();
    const plugin = [...plugins, ...hidden].find(p => p.manifest.id === pluginId);
    if (!plugin) return `no plugin ${pluginId}`;
    const { manifest } = plugin;
    if (gameId !== undefined && !manifest.games.some(g => g.id === gameId))
        return `${shownText(manifest.name)} doesn't offer that game`;
    const problem = control.opts.fileGrants.accept(manifest, shown);
    if (problem !== null) return problem;
    return control.permissions.filesAgreed(gameId === undefined ? [] : [gameId]);
}

/** What the Permissions page is sent: every game a loaded plugin offers, with its status. With no
 * desk nothing is answered, so a game asks first (never Allowed by default). */
export function permissionListing(control: PluginControl): PermissionsListing {
    const { blocks, consent } = control.opts;
    return permissionsListing({
        blocks,
        answers: () => consent?.answers() ?? { problem: null, answers: [] },
        paused: gameId => consent?.mapBuildPaused(gameId) ?? false,
        games: () => offeredGames(control),
    });
}

/* a missing desk is a refusal (fail closed): only a test control that says so builds without one */
function mayBuildByItself(control: PluginControl, gameId: string): boolean {
    if (control.opts.consent === undefined) return control.opts.buildsWithoutDesk === true;
    return permissionListing(control).games.some(
        g => g.gameId === gameId && (g.status === 'allowed' || g.status === 'partly-allowed'),
    );
}

/** The Permissions page's routes, over the control's one write function (SETTINGS-278). */
export const permissionRoutesOf = (control: PluginControl): Route[] =>
    permissionRoutes({
        writer: control.permissions,
        known: gameId => control.ownerOf(gameId) !== undefined,
        listing: () => permissionListing(control),
        log: line => control.opts.log(line),
    });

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

/** Moves what the old plugin-wide switches held to each game, as far as it can now; a reason it
 * couldn't goes to the journal, and the held switches keep their games off until it can. */
export function reconcilePermissions(control: PluginControl): void {
    const why = control.permissions.reconcile(false);
    if (why !== null) control.opts.log(`[permissions] not moved to each game yet: ${why}`);
}

/** Why a build of `gameId` from `folder` may not start, or null: maps held, the first-time prompt
 * paused, the folder or the game blocked (MAP-83), or the files not yet agreed (SETTINGS-276). */
export function startRefusal(
    control: PluginControl,
    start: { owner: PluginManifest; gameId: string; folder: string; how: 'player' | 'launch' },
): string | null {
    const { owner, gameId, folder, how } = start;
    const { blocks, consent } = control.opts;
    /* a build nobody pressed Build for waits until the game's status says it may read (SETTINGS-277) */
    if (how === 'launch' && !mayBuildByItself(control, gameId))
        return 'nothing is built by itself until you decide what its plugin may read';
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
        snapshot: () => snapshotFiles(opts.blocks.configDir, PERMISSION_FILES),
        legacy: new LegacyFiles(opts.blocks.configDir, line => opts.log(line)),
        changed: () => {
            opts.consent?.refresh();
            opts.onLiveSources(control.liveSources(), control.blockedSources());
        },
        log: line => opts.log(line),
    };
}
