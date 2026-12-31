import type { JobStatus, PluginView } from '@mabelguide/sdk';
import { mapsAreOlder } from '../map/mapsCode.js';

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
    /** what is true now under that headline, or null where nothing more is known (SETTINGS-488) */
    now: string | null;
    /** what the button does, in words, or null with no button or nothing to add */
    buttonWords: string | null;
}

const BUILD_NOW = 'Your PC builds them slowly while you play, starting with where you are.';
const BUILD_WORDS =
    'Makes every map now, so there’s no waiting later. It takes a while and uses more disk space.';
const REBUILD_WORDS = 'Checks every map, and makes again any that need it.';

/** Whether the PC can build this game's maps: it names the files it looks for, or has a folder,
 * one it can't offer, or one it found. A game that can't has no `lookedFor` (FILES-33). */
export const buildsMaps = (game: PluginGame): boolean =>
    game.lookedFor !== undefined ||
    game.sources.length > 0 ||
    game.unoffered.length > 0 ||
    game.found != null;

/* the PC starts no build by itself after a Not now or a cancelled or failed run (FIRSTRUN-12, MAP-81) */
function notBuiltHeadline(
    game: PluginGame,
    folder: string | null,
    cancelled: boolean,
): MapsHeadline {
    const byItself = !cancelled && game.build?.declined !== true && game.build?.ended == null;
    return {
        headline: byItself ? 'Maps are built as you play' : 'Maps are not built',
        button: 'Build',
        folder,
        now: byItself ? BUILD_NOW : 'Your PC won’t build them by itself.',
        buttonWords: BUILD_WORDS,
    };
}

/** Whether the game's last build ended with failures: this session's job for it, or the build
 * record's own word after a restart (SETTINGS-676). A cancelled build is not one. */
function lastBuildEndedBadly(game: PluginGame, job: JobStatus | null): boolean {
    if (job?.gameId === game.id && job.state !== 'running') {
        return job.state === 'failed' || (job.state === 'done' && job.failed > 0);
    }
    return game.maps.state !== 'unknown' && game.maps.lastBuildFailed === true;
}

/** SETTINGS-872: the Rebuild just pressed found everything built (nothing built, none failed). */
export const checkedNothing = (job: JobStatus | null): boolean =>
    job !== null && job.state === 'done' && job.built === 0 && job.failed === 0 && job.upToDate > 0;

/** The headline of built maps, and what is true now under it (SETTINGS-45, SETTINGS-676). */
function builtWords(
    game: PluginGame,
    job: JobStatus | null,
): Pick<MapsHeadline, 'headline' | 'now'> {
    if (mapsAreOlder(game.maps)) return { headline: 'Maps need rebuilding', now: null };
    if (lastBuildEndedBadly(game, job)) {
        return { headline: 'The last build ended with failures', now: null };
    }
    return {
        headline: 'Every map is built',
        now:
            job?.gameId === game.id && checkedNothing(job)
                ? 'Checked. Nothing needed changing.'
                : 'Every map is already built.',
    };
}

/** How a game's maps are being made now, and the one button that follows (SETTINGS-376). A folder
 * found that waits for the player's answer is said under it whenever one builds meanwhile
 * (GAMEDIR-50). */
export function mapsHeadline(game: PluginGame, job: JobStatus | null): MapsHeadline {
    const head = mapsHeadlineOf(game, job);
    if (
        game.found == null ||
        head.folder === null ||
        head.button === null ||
        head.button === 'Stop'
    )
        return head;
    const waits = `A folder was found for ${game.title}: it waits for your answer`;
    return { ...head, now: head.now === null ? waits : `${head.now} ${waits}` };
}

function mapsHeadlineOf(game: PluginGame, job: JobStatus | null): MapsHeadline {
    const folder = game.sources.find(s => !s.blocked)?.folder ?? null;
    if (job?.gameId === game.id && job.state === 'running') {
        return {
            headline: 'Building every map…',
            button: 'Stop',
            folder,
            now: 'Every map is being built.',
            buttonWords: null,
        };
    }
    const everyFolderBlocked = game.sources.length > 0 && folder === null;
    if (game.blocked || everyFolderBlocked) {
        return {
            headline: 'Maps are paused (the game’s files are off)',
            button: null,
            folder,
            now: null,
            buttonWords: null,
        };
    }
    if (folder === null) {
        const headline = !buildsMaps(game)
            ? 'Mabel builds no maps for this game'
            : game.found != null
              ? `A folder was found for ${game.title}: it waits for your answer`
              : 'No game files were found to build maps from';
        return {
            headline,
            button: null,
            folder,
            now: null,
            buttonWords: null,
        };
    }
    switch (game.maps.state) {
        case 'built':
            /* other asset code built them: the page's note says so, and a rebuild is the fix (SETTINGS-45) */
            return {
                ...builtWords(game, job),
                button: 'Rebuild',
                folder,
                buttonWords: REBUILD_WORDS,
            };
        case 'none':
            /* after a cancel or a delete the PC builds nothing by itself (MAP-81, SETTINGS-695) */
            return notBuiltHeadline(game, folder, game.maps.cancelled === true);
        case 'unknown':
            return {
                headline: `Can’t tell whether maps are built: ${game.maps.reason}`,
                button: 'Build',
                folder,
                now: null,
                buttonWords: BUILD_WORDS,
            };
    }
}
