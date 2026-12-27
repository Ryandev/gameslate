import type { PluginView } from '@gameslate/sdk';

/* What Settings → Games draws, read from the PC's plugin list (SETTINGS-222 to 224). */

/** One game with the plugin that provides it. */
export interface GameEntry {
    game: PluginView['games'][number];
    pluginId: string;
    pluginName: string;
    version: string;
    /** the plugin's files are all accepted (FILES-09) */
    filesAccepted: boolean;
}

export interface GameGroup {
    name: string;
    games: GameEntry[];
}

/** Every game of every plugin, in the PC's order. */
export const gamesOf = (plugins: readonly PluginView[]): GameEntry[] =>
    plugins.flatMap(p =>
        p.games.map(game => ({
            game,
            pluginId: p.id,
            pluginName: p.name,
            version: p.version,
            filesAccepted: p.files.accepted,
        })),
    );

export const gamesCountLine = (n: number): string =>
    `${n} ${n === 1 ? 'game' : 'games'} GameSlate can follow.`;

/** The game an address names: an exact id of the list, nothing else (SETTINGS-220, 234). */
export const findGame = (games: readonly GameEntry[], id: string): GameEntry | undefined =>
    games.find(g => g.game.id === id);

const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' });

/** Groups by the plugin's name until the PC names a game's system (SETTINGS-223). */
export function groupGames(games: readonly GameEntry[]): GameGroup[] {
    const groups = new Map<string, GameEntry[]>();
    for (const g of games) groups.set(g.pluginName, [...(groups.get(g.pluginName) ?? []), g]);
    return [...groups]
        .map(([name, list]) => ({
            name,
            games: [...list].sort((a, b) => byText(a.game.title, b.game.title)),
        }))
        .sort((a, b) => byText(a.name, b.name));
}

/** The games whose title or group name holds `text`, ignoring case; blank keeps all (SETTINGS-224). */
export function searchGames(games: readonly GameEntry[], text: string): GameEntry[] {
    const q = text.trim().toLowerCase();
    if (q === '') return [...games];
    return games.filter(
        g => g.game.title.toLowerCase().includes(q) || g.pluginName.toLowerCase().includes(q),
    );
}
