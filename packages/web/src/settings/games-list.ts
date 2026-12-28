import type { JobStatus, PluginView } from '@gameslate/sdk';

/* What Settings → Games shows, made from the plugin list the PC sends (SETTINGS-371 to 376). The
 * PC names no console for a game: a game's system is the name of the plugin that provides it. */

export type PluginGame = PluginView['games'][number];

export interface GameEntry {
    game: PluginGame;
    plugin: Pick<PluginView, 'id' | 'name' | 'version' | 'files' | 'installed'>;
}

export interface GameGroup {
    plugin: GameEntry['plugin'];
    games: GameEntry[];
}

const byText = (a: string, b: string) => a.localeCompare(b);

/** Every game of the installed plugins, in plugin-name then title order. */
export const gamesOf = (plugins: readonly PluginView[]): GameEntry[] =>
    plugins
        .flatMap(plugin => plugin.games.map(game => ({ game, plugin })))
        .sort((a, b) => byText(a.plugin.name, b.plugin.name) || byText(a.game.title, b.game.title));

/** The games that hold every word typed in their title or their plugin's name (SETTINGS-373). */
export function filterGames(entries: readonly GameEntry[], query: string): GameEntry[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter(({ game, plugin }) => {
        const text = `${game.title} ${plugin.name}`.toLowerCase();
        return words.every(w => text.includes(w));
    });
}

/** The entries grouped under their plugin, groups by plugin name, games by title (SETTINGS-371). */
export function groupGames(entries: readonly GameEntry[]): GameGroup[] {
    const groups = new Map<string, GameGroup>();
    for (const entry of entries) {
        const group = groups.get(entry.plugin.id) ?? { plugin: entry.plugin, games: [] };
        group.games.push(entry);
        groups.set(entry.plugin.id, group);
    }
    return [...groups.values()].sort((a, b) => byText(a.plugin.name, b.plugin.name));
}

export interface GameSystem {
    plugin: GameEntry['plugin'];
    count: number;
}

/** The systems, one per plugin with games, and how many games each has (SETTINGS-440). */
export const systemsOf = (entries: readonly GameEntry[]): GameSystem[] =>
    groupGames(entries).map(g => ({ plugin: g.plugin, count: g.games.length }));

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The line under a game's title: its system, or null when that is the title itself, so the name
 * is printed once (SETTINGS-445). */
export const systemLineOf = ({ game, plugin }: GameEntry): string | null =>
    sameText(game.title, plugin.name) ? null : plugin.name;

/** The game of an address among those the PC lists, or undefined. */
export const findGame = (entries: readonly GameEntry[], id: string): GameEntry | undefined =>
    entries.find(e => e.game.id === id);

export type MapsButton = 'Build' | 'Rebuild' | 'Stop';

export interface MapsHeadline {
    headline: string;
    /** the one next step, or none */
    button: MapsButton | null;
    /** the folder a build would use: the first the player hasn't blocked */
    folder: string | null;
}

/** How a game's maps are being made now, and the one button that follows (SETTINGS-376). */
export function mapsHeadline(game: PluginGame, job: JobStatus | null): MapsHeadline {
    const folder = game.sources.find(s => !s.blocked)?.folder ?? null;
    if (job?.gameId === game.id && job.state === 'running') {
        return { headline: 'Building every map…', button: 'Stop', folder };
    }
    const everyFolderBlocked = game.sources.length > 0 && folder === null;
    if (game.blocked || everyFolderBlocked) {
        return { headline: 'Maps are paused (the game’s files are off)', button: null, folder };
    }
    if (folder === null) {
        return { headline: 'No game files were found to build maps from', button: null, folder };
    }
    switch (game.maps.state) {
        case 'built':
            return { headline: 'Every map is built', button: 'Rebuild', folder };
        case 'none':
            return { headline: 'Maps are built as you play', button: 'Build', folder };
        case 'unknown':
            return {
                headline: `Can’t tell whether maps are built: ${game.maps.reason}`,
                button: 'Build',
                folder,
            };
    }
}
