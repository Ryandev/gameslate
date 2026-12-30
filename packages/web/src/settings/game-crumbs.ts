import type { PluginsResponse } from '@mabelguide/sdk';
import type { GamesPlace, GamesTarget } from '../hooks/useGamePlace.js';
import { hashOfGamePlace, hashOfSystemPlace } from './game-hash.js';
import { findGame, gamesOf, systemsOf } from './games-list.js';
import type { Crumb } from './plugin-crumbs.js';

/** The step after "Games" for a game's page (SETTINGS-374) or a system's games (SETTINGS-441): the
 * game's title, or the system's name. One the PC doesn't list has none, and is shown the list. */
export function gameCrumbs(
    place: GamesPlace,
    data: Pick<PluginsResponse, 'plugins'> | null | undefined,
    onGo: (to: GamesTarget) => void,
): Crumb[] {
    if (!data) return [];
    const entries = gamesOf(data.plugins);
    if (place.game !== null) {
        const entry = findGame(entries, place.game);
        if (entry === undefined) return [];
        const to = { game: place.game };
        return [{ label: entry.game.title, href: hashOfGamePlace(to.game), onGo: () => onGo(to) }];
    }
    if (place.system !== null) {
        const system = systemsOf(entries).find(s => s.plugin.id === place.system);
        if (system === undefined) return [];
        const to = { system: system.plugin.id };
        return [
            { label: system.plugin.name, href: hashOfSystemPlace(to.system), onGo: () => onGo(to) },
        ];
    }
    return [];
}
