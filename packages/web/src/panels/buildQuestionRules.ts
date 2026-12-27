import type { ConsentState } from '../session/consent-messages.js';
import type { BuildAsk as GameBuild, PluginsResponse, PluginView } from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';

/*
 * "Build the maps for <game>?" (docs/specs/first-run.md, FIRSTRUN-10 to 15): whether it is asked
 * now, and what one press does. Pure, so the rules are tested without a page.
 */

type Game = PluginView['games'][number];

/** What the question and the Map's own button use of the PC. */
export type BuildApi = Pick<PluginsApi, 'acceptFiles' | 'enableMaps' | 'startJob' | 'buildAnswer'>;

/** What the question is about, or why it says the game's files aren't found (FIRSTRUN-15). */
export type BuildQuestionFacts =
    | { kind: 'ask'; plugin: PluginView; game: Game; folder: string }
    | { kind: 'not-found'; plugin: PluginView; game: Game };

/** The core's words for a game whose files are not found: nothing the plugin wrote but the game's
 * name, and where to look (FIRSTRUN-15, FILES-32). */
export const FILES_NOT_FOUND =
    "GameSlate couldn't find this game's files on this PC, so there is nothing to build maps from yet. Settings → Plugins says where it looks.";

/** What the question says of the wait (FIRSTRUN-26): no number, and the place first only where the
 * PC says the plugin builds it so. */
export const BUILD_MEANWHILE = 'You can play meanwhile.';
export const BUILD_PLACE_FIRST =
    "The place you're in comes first, and the rest builds while you play.";
export const buildWaitWords = (placeFirst: boolean | undefined): string =>
    placeFirst === true ? BUILD_PLACE_FIRST : BUILD_MEANWHILE;

/** The folders' lines with the one the game was found in on top (FIRSTRUN-26). */
export function foundFirst<T extends { folder: string }>(lines: readonly T[], found: string): T[] {
    const is = (l: T) => found === l.folder || found.startsWith(`${l.folder}/`);
    return [...lines.filter(is), ...lines.filter(l => !is(l))];
}

export const ANSWER_ELSEWHERE = 'Answer on the PC or a paired device.';

/* is the read question about this game still open or answered anything but Allow (SETTINGS-107): a
 * game with state and none of these is read, so the player said yes (the launch option, on Linux,
 * is the yes) */
const readQuestionOpen = (consent: ConsentState | null, gameId: string): boolean =>
    consent !== null &&
    [...consent.prompts, ...consent.paused, ...consent.blockedAllowed].some(
        e => e.game.id === gameId,
    );

/* what the PC says of a game that has none built: asked, or the files are not there (FIRSTRUN-15);
 * `ignoreNo`: the player's own no (Not now, a cancel or a failure) and the PC building by itself
 * are left out, for the Map's own button (FIRSTRUN-12) */
function candidate(
    data: PluginsResponse,
    gameId: string,
    ignoreNo: boolean,
): { plugin: PluginView; game: Game; build: GameBuild } | null {
    const plugin = data.plugins.find(p => p.games.some(g => g.id === gameId));
    const game = plugin?.games.find(g => g.id === gameId);
    const build = game?.build;
    if (!plugin || !game || !build || !plugin.features.assets.available) return null;
    /* map building off is the player's choice, whatever the game: nothing is asked (FIRSTRUN-10) */
    if (!plugin.features.assets.on) return null;
    if (game.maps.state !== 'none' || game.blocked) return null;
    if (ignoreNo) return { plugin, game, build };
    /* files already allowed: the PC builds by itself as the game starts (MAP-80), so no question
     * is flashed for it; a no is the player's: Not now, or a cancel or failure of this build
     * (MAP-81), over a restart too, since the PC says it */
    if (plugin.files.accepted || build.declined || build.ended !== null) return null;
    return { plugin, game, build };
}

/** What the build question is now, or null when it is not asked: only while the game is being read,
 * after the read question's Allow (FIRSTRUN-11); only for a plugin that builds maps for a game
 * with none built, never for a rebuild (FIRSTRUN-14); never again by itself after Not now or a
 * cancelled or failed build (FIRSTRUN-12); only from a folder the PC says holds the game's files,
 * and "not found" only when it looked and found nothing (FIRSTRUN-15). The PC decides each of
 * these (`game.build`): this only reads them. */
export function questionFor(facts: {
    data: PluginsResponse | null;
    gameId: string | null;
    /** the game's state is arriving: it is being read */
    reading: boolean;
    consent: ConsentState | null;
    /** the Map's own button: leave the player's no out */
    ignoreNo?: boolean;
}): BuildQuestionFacts | null {
    const { data, gameId, consent } = facts;
    if (!data || gameId === null || !facts.reading) return null;
    if (readQuestionOpen(consent, gameId) || data.job?.state === 'running') return null;
    const found = candidate(data, gameId, facts.ignoreNo === true);
    if (found === null) return null;
    const { plugin, game, build } = found;
    if (build.folder !== null) return { kind: 'ask', plugin, game, folder: build.folder };
    /* the PC may not be able to say where it looks (FILES-19) */
    return build.missing && data.foldersError === null ? { kind: 'not-found', plugin, game } : null;
}

/** One press of Build maps (FIRSTRUN-10): the plugin's file grants the screen showed (FILES-08),
 * then its map-building switch, then the start of the build, stopping at the first refusal and
 * saying it. A refused start leaves the grants and the switch as just set. Throws the PC's
 * reason. */
export async function pressBuild(
    api: Pick<BuildApi, 'acceptFiles' | 'enableMaps' | 'startJob'>,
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
