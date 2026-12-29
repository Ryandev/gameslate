import type { PluginManifest, ReadPlace } from '@gameslate/sdk';
import { folderIsBlocked, mapsHeldFor, type BlocksNow } from '../attach/reading-blocks.js';
import { folderResolver } from '../game-folders/game-folders.js';
import type { ListingLook } from './listing-look.js';

/*
 * The folders the plugin list names (docs/specs/plugin-files.md, FILES-34, 41): what the look at the
 * disk found, with the player's own answer beside each. The answers are read as the list is made and
 * never with the look (SETTINGS-644).
 */

type Game = PluginManifest['games'][number];

/** Whether no map of the game is built from a folder: the player blocked the game or the folder, or
 * the game's maps are held (SETTINGS-672), or what was blocked can't be read. */
export function folderIsOff(
    at: { look: ListingLook; blocks: BlocksNow },
    of: { pluginId: string; gameId: string; folder: string },
): boolean {
    const { look, blocks } = at;
    return (
        blocks.kind === 'problem' ||
        blocks.games.has(of.gameId) ||
        mapsHeldFor(blocks, of.pluginId, of.gameId) ||
        folderIsBlocked(blocks.folders, of.folder, folderResolver(look.pc))
    );
}

/** Each game's folders as the list says them. */
export const listedPlaces =
    (at: { look: ListingLook; blocks: BlocksNow }, of: { pluginId: string; paired: boolean }) =>
    (game: Game): ReadPlace[] =>
        at.look.checks
            .places(game, of)
            .map(place =>
                folderIsOff(at, { pluginId: of.pluginId, gameId: game.id, folder: place.folder })
                    ? { ...place, blocked: true }
                    : place,
            );
