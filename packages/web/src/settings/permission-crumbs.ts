import type { Crumb } from './plugin-crumbs.js';
import { hashOfPermissionGame, type PermissionsListing } from './permissions-state.js';

/** The step after "Permissions" for a game's page (SETTINGS-392): the game's title. A game the PC
 * doesn't list has none: its address shows the list. */
export function permissionCrumbs(
    gameId: string | null,
    data: Pick<PermissionsListing, 'games'> | null,
    onGo: (gameId: string) => void,
): Crumb[] {
    const game = data?.games.find(g => g.gameId === gameId);
    if (gameId === null || !game) return [];
    return [{ label: game.title, href: hashOfPermissionGame(gameId), onGo: () => onGo(gameId) }];
}
