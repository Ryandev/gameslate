import type { ConsentAnswers } from './consent-messages.js';
import { shownText } from './consent-facts.js';
import {
    folderIsBlocked,
    mapsHeldFor,
    type FolderResolver,
    type ReadingBlocks,
} from './reading-blocks.js';
import {
    permissionStatus,
    type AnswerKind,
    type PermissionInputs,
    type PermissionView,
} from './permission-status.js';

/*
 * What the Permissions page is sent (docs/specs/settings.md, SETTINGS-252, 283): each game a loaded
 * plugin offers, with its status and switches from the one status function. Ids, the game's and the
 * plugin's own titles as text, statuses and switch states; no path, program, process, build id or
 * answer's builds.
 */

/** A game a loaded plugin offers, and the folders the cog offers its maps to be built from. */
export interface OfferedGame {
    pluginId: string;
    pluginName: string;
    gameId: string;
    title: string;
    folders: readonly string[];
}

export interface PermissionViewDeps {
    blocks: Pick<ReadingBlocks, 'now'>;
    answers: () => ConsentAnswers;
    /** an update's pause waits for the player (SETTINGS-113) */
    paused: (gameId: string) => boolean;
    games: () => readonly OfferedGame[];
    /** whether the Allows kept for the game cover every build its plugin lists now (SETTINGS-255) */
    coversAllBuilds: (pluginId: string, gameId: string) => boolean;
    /** a folder's real path: one folder under two names is one switch, as a build sees it */
    resolveFolder: FolderResolver;
    /** why the record of agreed folders can't be used, or null: every write is refused then, so no
     * switch may be shown as usable (SETTINGS-351) */
    foldersProblem: () => string | null;
}

export interface GamePermissionView extends PermissionView {
    /** Remove left this game to agree to its plugin's files again before a map build (SETTINGS-276,
     * 415); only the paired listing carries it, never `GET /api/plugins` (SETTINGS-257) */
    filesAgain: boolean;
    gameId: string;
    title: string;
    plugin: { id: string; name: string };
}

export interface PermissionsListing {
    /** why no status can be trusted, in fixed words, or null (SETTINGS-265) */
    problem: string | null;
    games: GamePermissionView[];
}

function answerKindOf(answers: ConsentAnswers, pluginId: string, gameId: string): AnswerKind {
    const row = answers.answers.find(a => a.plugin.id === pluginId && a.game.id === gameId);
    if (!row) return 'none';
    return row.answer === 'some' ? 'mixed' : row.answer;
}

export function permissionsListing(deps: PermissionViewDeps): PermissionsListing {
    const blocks = deps.blocks.now();
    const answers = deps.answers();
    const damaged =
        (blocks.kind === 'problem' ? blocks.reason : answers.problem) ?? deps.foldersProblem();
    const offered = deps.games();
    const games = offered.map((g): GamePermissionView => {
        const input: PermissionInputs = {
            damaged,
            read: blocks.kind === 'ok' && !blocks.games.has(g.gameId),
            live:
                blocks.kind === 'ok' &&
                !blocks.liveOff.has(g.gameId) &&
                !blocks.heldLive.has(g.pluginId),
            folders: g.folders.map(folder => ({
                folder,
                on:
                    blocks.kind === 'ok' &&
                    !folderIsBlocked(blocks.folders, folder, deps.resolveFolder) &&
                    !mapsHeldFor(blocks, g.pluginId, g.gameId),
                sharedWith: offered
                    .filter(o => o.gameId !== g.gameId && o.folders.includes(folder))
                    .map(o => ({ gameId: o.gameId, title: shownText(o.title) })),
            })),
            answer: answerKindOf(answers, g.pluginId, g.gameId),
            coversAllBuilds: deps.coversAllBuilds(g.pluginId, g.gameId),
            paused: deps.paused(g.gameId),
        };
        return {
            gameId: g.gameId,
            title: shownText(g.title),
            plugin: { id: g.pluginId, name: shownText(g.pluginName) },
            filesAgain: blocks.kind === 'ok' && blocks.filesAgain.has(g.gameId),
            ...permissionStatus(input),
        };
    });
    return { problem: damaged, games };
}
