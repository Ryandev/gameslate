import type { ConsentState } from '../session/consent-messages.js';
import type { PluginsResponse, PluginView } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';
import type { Declined } from '../hooks/useBuildQuestion.js';

/*
 * "Build the maps for <game>?" (docs/specs/first-run.md, FIRSTRUN-10 to 15): whether it is asked
 * now, and what one press does. Pure, so the rules are tested without a page.
 */

type Game = PluginView['games'][number];

/** What the question is about, or why it says the game's files aren't found (FIRSTRUN-15). */
export type BuildQuestionFacts =
    | { kind: 'ask'; plugin: PluginView; game: Game; folder: string }
    | { kind: 'not-found'; plugin: PluginView; game: Game };

/** The core's words for a game whose files are not found: nothing the plugin wrote but the game's
 * name, and where to look (FIRSTRUN-15, FILES-32). */
export const FILES_NOT_FOUND =
    "GameSlate couldn't find this game's files on this PC, so there is nothing to build maps from yet. Settings → Plugins says where it looks.";

export const BUILD_TIME_WORDS =
    'This can take from a few minutes to about an hour. You can play meanwhile.';

export const ANSWER_ELSEWHERE = 'Answer on the PC or a paired device.';

/* is the read question about this game still open or answered anything but Allow (SETTINGS-107): a
 * game with state and none of these is read, so the player said yes (the launch option, on Linux,
 * is the yes) */
const readQuestionOpen = (consent: ConsentState | null, gameId: string): boolean =>
    consent !== null &&
    [...consent.prompts, ...consent.paused, ...consent.blockedAllowed].some(
        e => e.game.id === gameId,
    );

/* the plugin and game the build question could be about: a plugin that builds maps for a game with
 * none built, not blocked, and not said Not now to (FIRSTRUN-10, 12, 14) */
function candidate(
    data: PluginsResponse,
    gameId: string,
    declined: readonly Declined[],
): { plugin: PluginView; game: Game } | null {
    const plugin = data.plugins.find(p => p.games.some(g => g.id === gameId));
    const game = plugin?.games.find(g => g.id === gameId);
    if (!plugin || !game || !plugin.features.assets.available) return null;
    if (game.maps.state !== 'none' || game.blocked) return null;
    return declined.some(d => d.gameId === gameId && d.pluginId === plugin.id)
        ? null
        : { plugin, game };
}

/** What the build question is now, or null when it is not asked: only while the game is being read,
 * after the read question's Allow (FIRSTRUN-11); only for a plugin that builds maps for a game
 * with none built, never for a rebuild (FIRSTRUN-14); never again by itself after Not now
 * (FIRSTRUN-12). */
export function questionFor(facts: {
    data: PluginsResponse | null;
    gameId: string | null;
    /** the game's state is arriving: it is being read */
    reading: boolean;
    consent: ConsentState | null;
    declined: readonly Declined[] | null;
}): BuildQuestionFacts | null {
    const { data, gameId, consent, declined } = facts;
    if (!data || gameId === null || !facts.reading || declined === null) return null;
    if (readQuestionOpen(consent, gameId) || data.job?.state === 'running') return null;
    const found = candidate(data, gameId, declined);
    if (found === null) return null;
    const { plugin, game } = found;
    const folder = game.sources.find(s => !s.blocked)?.folder;
    if (folder !== undefined) return { kind: 'ask', plugin, game, folder };
    /* folders that exist but are all blocked are the player's own doing; a running game's folder
     * waits for its own yes (GAMEDIR-07); the PC may not be able to say where it looks (FILES-19) */
    const unsaid = game.sources.length > 0 || game.found != null || data.foldersError !== null;
    return unsaid ? null : { kind: 'not-found', plugin, game };
}

/** One press of Build maps (FIRSTRUN-10): the plugin's file grants the screen showed (FILES-08),
 * then its map-building switch, then the start of the build, stopping at the first refusal and
 * saying it. A refused start leaves the grants and the switch as just set. Throws the PC's
 * reason. */
export async function pressBuild(
    api: Pick<PluginsApi, 'acceptFiles' | 'enableMaps' | 'startJob'>,
    facts: Extract<BuildQuestionFacts, { kind: 'ask' }>,
): Promise<void> {
    const { plugin, game, folder } = facts;
    if (!plugin.files.accepted) await api.acceptFiles(plugin.id, plugin.files.grants);
    if (!plugin.features.assets.on) await api.enableMaps(plugin.id);
    try {
        await api.startJob(game.id, folder);
    } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        throw new Error(
            `The files are allowed and map building is on, but the build did not start: ${why}`,
            { cause: e },
        );
    }
}
