import type { PluginsResponse } from '@gameslate/sdk';
import { hashOfGamePlace } from './game-hash.js';
import { findGame, gamesOf } from './games-list.js';
import type { Crumb } from './plugin-crumbs.js';

/** The step after "Games" for a game's page (SETTINGS-374): its title. A game the PC doesn't list
 * has none, and is shown the list. */
export function gameCrumbs(
    place: string | null,
    data: Pick<PluginsResponse, 'plugins'> | null | undefined,
    onGo: (to: string) => void,
): Crumb[] {
    if (place === null || !data) return [];
    const entry = findGame(gamesOf(data.plugins), place);
    if (entry === undefined) return [];
    return [{ label: entry.game.title, href: hashOfGamePlace(place), onGo: () => onGo(place) }];
}
