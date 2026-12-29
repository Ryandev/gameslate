import type { ConsentState } from '../session/consent-messages.js';
import {
    guardNotNull,
    type BuildAsk as GameBuild,
    type FileLine,
    type PluginsResponse,
    type PluginView,
} from '@gameslate/sdk';
import type { PluginsApi } from '../hooks/usePlugins.js';

/*
 * "Build the maps for <game>?" (docs/specs/first-run.md, FIRSTRUN-10 to 15): whether it is asked
 * now, and what one press does. Pure, so the rules are tested without a page.
 */

type Game = PluginView['games'][number];

/** What the question and the Map's own button use of the PC. */
export type BuildApi = Pick<
    PluginsApi,
    'acceptFiles' | 'enableMaps' | 'startJob' | 'buildAnswer' | 'answerFolder' | 'listPlugins'
>;

/** The folder the PC found the running game in, offered to this screen (GAMEDIR-07): the offer's
 * id, which is all an answer names, and the line of the files its agreement allows. */
export type FoundOffer = NonNullable<Game['found']>;

/** What the question is about, or why it says the game's files aren't found (FIRSTRUN-15).
 * `found`: `folder` is the running game's own folder as the PC names it, still to be agreed to
 * (FIRSTRUN-90). */
export type BuildQuestionFacts =
    | { kind: 'ask'; plugin: PluginView; game: Game; folder: string; found?: FoundOffer }
    | { kind: 'not-found'; plugin: PluginView; game: Game };

/** The core's words for a game whose files are not found: nothing the plugin wrote but the game's
 * name, and where to look (FIRSTRUN-15, FILES-32). */
export const FILES_NOT_FOUND =
    "GameSlate couldn't find this game's files on this PC, so there is nothing to build maps from yet. The game's page in Settings says where it looks.";

/** The core's words for a game whose folder the PC found and won't read (FIRSTRUN-100): said once,
 * whatever the number of folders, with each folder's reason as its own sentence beneath
 * (`refusalSentence`) and the way to the game's page after them (`FOLDERS_REFUSED_MORE`). */
export const foldersRefusedLead = (folders: number): string =>
    folders === 1
        ? "GameSlate found a folder for this game but won't read it."
        : "GameSlate found folders for this game but won't read them.";

export const FOLDERS_REFUSED_MORE = "The game's page in Settings says more.";

/** The PC's reason as a sentence: it may begin "asks to read ~/x: ..." or already end in a full
 * stop, so it is capitalised (a name or path is left alone) and ends in exactly one. */
export const refusalSentence = (reason: string): string => {
    const said = reason.trim().replace(/[.\s]+$/, '');
    return `${said.charAt(0).toUpperCase()}${said.slice(1)}.`;
};

/** What the question says of the wait (FIRSTRUN-26): no number of minutes. */
export const BUILD_MEANWHILE = "You can play meanwhile: each map shows as soon as it's built.";

/** The folders' lines with the one the game was found in on top (FIRSTRUN-26). */
export function foundFirst<T extends { folder: string }>(lines: readonly T[], found: string): T[] {
    const bare = (f: string) => f.replace(/\/+$/, '');
    const here = bare(found);
    const is = (l: T) => {
        const folder = bare(l.folder);
        return here === folder || here.startsWith(`${folder}/`);
    };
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
    if (build.declined || build.ended !== null) return null;
    return builtByItself(plugin, game, build) ? null : { plugin, game, build };
}

/* the PC builds by itself as the game starts (MAP-80) where the files are allowed, but only from a
 * folder it already offers: the running game's own folder still needs the question (FIRSTRUN-90) */
const builtByItself = (plugin: PluginView, game: Game, build: GameBuild): boolean =>
    plugin.files.accepted &&
    (build.folder !== null || !game.found) &&
    !foundIsBuildFolder(game, build);

/* the found folder is the one the build runs from: an agreement that asks again for more files
 * (GAMEDIR-46), named by the PC as its source is, so the old files aren't built from unasked */
function foundIsBuildFolder(game: Game, build: GameBuild): boolean {
    if (!game.found || build.folder === null) return false;
    const source = game.sources.find(s => s.folder === build.folder);
    return (source?.shown ?? build.folder) === game.found.folder;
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
    if (build.folder !== null && !foundIsBuildFolder(game, build))
        return { kind: 'ask', plugin, game, folder: build.folder };
    /* no folder builds yet, but the PC found where the game runs: that folder is asked for, as the
     * PC names it, and agreed to by the press (FIRSTRUN-90); it is not "not found" */
    if (game.found)
        return { kind: 'ask', plugin, game, folder: game.found.folder, found: game.found };
    /* the PC may not be able to say where it looks (FILES-19) */
    return build.missing && data.foldersError === null ? { kind: 'not-found', plugin, game } : null;
}

/** The closed line's second half (FIRSTRUN-93, 95). */
export const NOT_HERE_ALLOWED_LATER = 'allowed too if they appear later';

/** Which of the plugin's lines the PC marks as not on this PC (`files.notHere`, over all the
 * plugin's games, FIRSTRUN-95): those are drawn under one closed line, none dropped, since FILES-09
 * asks for all of them (FIRSTRUN-93). A PC that does not say (`notHere` absent) leaves every line
 * open: unknown is not missing. A line of every file is never folded, whatever its folder. */
export function splitLines(
    lines: readonly FileLine[],
    notHere: readonly string[] | undefined,
): { here: FileLine[]; elsewhere: FileLine[] } {
    const gone = new Set(notHere ?? []);
    const folded = (l: FileLine) => gone.has(l.folder) && !/\bevery file\b/.test(l.files);
    return { here: lines.filter(l => !folded(l)), elsewhere: lines.filter(folded) };
}

/* the name the PC gives the running game's folder once it is agreed: its listing's source that
 * says the folder as the question named it (FIRSTRUN-91) */
async function agreedFolder(
    api: Pick<BuildApi, 'listPlugins'>,
    facts: Extract<BuildQuestionFacts, { kind: 'ask' }>,
    found: FoundOffer,
): Promise<string> {
    const listing = await api.listPlugins();
    const game = listing.plugins
        .find(p => p.id === facts.plugin.id)
        ?.games.find(g => g.id === facts.game.id);
    const name = game?.sources.find(s => s.shown === found.folder && !s.blocked)?.folder;
    guardNotNull(
        name,
        `${found.folder} is agreed, but the PC does not offer it to build from now (it moved, or is blocked).`,
    );
    return name;
}

/** One press of Build maps (FIRSTRUN-10): the plugin's file grants the screen showed (FILES-08),
 * then its map-building switch, then the start of the build, stopping at the first refusal and
 * saying it. A refused start leaves the grants and the switch as just set. For the running game's
 * own folder the player's yes to that folder comes first, by the offer's id (FIRSTRUN-91), and the
 * build starts from the name the PC then gives it. While the lines are on screen the yes to them
 * is always sent, with the game's id: Remove permissions leaves the files allowed and the PC asks
 * again for that game only (SETTINGS-415), which the list does not say (FIRSTRUN-96). Throws the
 * PC's reason. */
export async function pressBuild(
    api: Pick<BuildApi, 'acceptFiles' | 'enableMaps' | 'startJob' | 'answerFolder' | 'listPlugins'>,
    facts: Extract<BuildQuestionFacts, { kind: 'ask' }>,
    on: { linesShown: boolean } = { linesShown: true },
): Promise<void> {
    const { plugin, game, found } = facts;
    if (found) await api.answerFolder(game.id, found.id, true);
    if (on.linesShown) await api.acceptFiles(plugin.id, plugin.files.grants, game.id);
    if (!plugin.features.assets.on) await api.enableMaps(plugin.id);
    const folder = found ? await agreedFolder(api, facts, found) : facts.folder;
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
