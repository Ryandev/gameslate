import type { PluginView, StorageResponse } from '@mabelguide/sdk';

/* What Settings → Storage shows, made from the PC's sizes and the plugin list (SETTINGS-411, 412). */

export interface StorageRow {
    gameId: string;
    /** the game's title where a loaded plugin lists it; null when none does (SETTINGS-412) */
    title: string | null;
    bytes: number;
}

/** Every game with built maps, largest first, each with its title where a plugin lists it. The
 * PC sends them in that order already; sorting here keeps the page true to its words whatever
 * the PC sent. */
export function storageRows(
    maps: StorageResponse['maps'],
    plugins: readonly Pick<PluginView, 'games'>[] | null,
): StorageRow[] {
    const titles = new Map(
        (plugins ?? []).flatMap(p => p.games.map(g => [g.id, g.title] as const)),
    );
    return maps
        .map(m => ({ gameId: m.gameId, title: titles.get(m.gameId) ?? null, bytes: m.bytes }))
        .sort((a, b) => b.bytes - a.bytes || a.gameId.localeCompare(b.gameId));
}
