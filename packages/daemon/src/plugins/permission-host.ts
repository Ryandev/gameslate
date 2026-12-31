import type { PluginControl } from './control.js';
import { gameFolderChoices } from '../game-folders/agreed-folders.js';
import { seenOnce } from '../game-folders/folder-checks.js';
import { hasDiscToFind } from '../game-folders/disc-search.js';
import { saveLinkTargets } from '../attach/link-targets.js';
import type { PermissionHost } from '../attach/permission-writes.js';
import { isWindowsProgram } from '../attach/consent-decision.js';
import { pcIsWindows } from '../config/build-pins.js';
import { pausedProblem } from '../attach/consent-posts.js';
import { shownText } from '../attach/consent-facts.js';
import { snapshotFiles } from '../attach/file-snapshot.js';
import { LegacyFiles } from '../attach/legacy-mirror.js';
import { reviewAgain } from './file-grants.js';
import {
    folderResolver,
    linkTarget,
    nameOnScreen,
    resolvedFolder,
    type FolderNameSource,
    type PcGameFolders,
} from '../game-folders/game-folders.js';
import type { FileGrant, PluginManifest } from '@mabelguide/sdk';
import type { PluginFeature } from './settings.js';
import type { Route } from '../http/routes.js';
import type { ListingLook } from './listing-look.js';
import { askOf } from './plugins-listing.js';
import { permissionRoutes } from '../attach/permission-routes.js';
import { answerRows } from '../attach/consent-answers.js';
import type { ConsentAnswers } from '../attach/consent-messages.js';
import {
    permissionsListing,
    type OfferedGame,
    type PermissionsListing,
    type PermissionViewDeps,
} from '../attach/permission-view.js';

/*
 * What the permission writer asks of the plugin control around it (docs/specs/settings.md,
 * SETTINGS-260): which plugin offers a game, the folders its maps build from, and what to tell the
 * readers once a change has held. Built from the control's own public parts.
 */

/* every file a permission change may write (SETTINGS-284); the old plugins.json is the mirror's (295) */
export const PERMISSION_FILES = [
    'reading-consents.json',
    'game-folders.json',
    'permissions.json',
    'reading-blocks.json',
    'plugins.json',
];

/* The PC's folders for one answer: looked up when first needed, then the same for every game and
 * folder in it. Finding them follows some 200 paths, and the Permissions list did it again for each
 * game, half a second at a time on a busy Windows PC (SETTINGS-701). Never held past the answer:
 * the next one looks afresh (SETTINGS-642). */
type PcOnce = () => PcGameFolders;
function pcOnce(control: PluginControl): PcOnce {
    let pc: PcGameFolders | null = null;
    return () => (pc ??= seenOnce(control.opts.gameFolders()));
}

/* the folders the cog offers this game's maps to be built from, as the page names them */
export function foldersOf(
    control: PluginControl,
    gameId: string,
    pc: PcOnce = pcOnce(control),
): readonly string[] {
    const owner = control.ownerOf(gameId);
    const game = owner?.games.find(g => g.id === gameId);
    if (!owner || !game || !control.loadedPlugins().assets.has(gameId)) return [];
    return gameFolderChoices(game, pc(), {
        pluginId: owner.id,
        paired: false,
    }).sources.map(s => s.folder);
}

/* the folders the cog offers a game, as one look at the disk found them; a game that builds no maps
 * is offered none, as `foldersOf` has it */
function foldersFromLook(control: PluginControl, look: ListingLook, gameId: string): string[] {
    const owner = control.ownerOf(gameId);
    const game = owner?.games.find(g => g.id === gameId);
    if (!owner || !game || !control.loadedPlugins().assets.has(gameId)) return [];
    return look.checks
        .of(game, { pluginId: owner.id, paired: false })
        .choices.sources.map(s => s.folder);
}

type FoldersOf = (gameId: string) => readonly string[];

function offeredGames(control: PluginControl, foldersFor: FoldersOf, only?: string): OfferedGame[] {
    return control.manifests().flatMap(({ manifest: m }) =>
        m.games
            .filter(g => only === undefined || g.id === only)
            .map(g => ({
                pluginId: m.id,
                pluginName: m.name,
                gameId: g.id,
                title: g.title,
                folders: foldersFor(g.id),
            })),
    );
}

/** What the player's answers say, from the desk, or (a wrapper has none) from the file itself:
 * every reader asks the same files (SETTINGS-290, 296). */
export function answersOf(control: PluginControl): ConsentAnswers {
    const { consent, consents } = control.opts;
    if (consent) return consent.answers();
    if (consents)
        return answerRows(
            consents.now(),
            control.manifests().map(p => p.manifest),
        );
    return { problem: null, answers: [] };
}

/** Why the answers file can't be used, or null. */
export function answersProblemOf(control: PluginControl): string | null {
    const { consent, consents } = control.opts;
    if (consent) return consent.problem();
    if (!consents) return null;
    const now = consents.now();
    return now.kind === 'problem' ? now.reason : null;
}

/** Why the agreed-folders record can't be used, or null: the page and the gate ask it here. */
export function foldersProblemOf(
    control: PluginControl,
    pc: PcOnce = pcOnce(control),
): string | null {
    const { runningFolders } = control.opts;
    /* a control without the held record (a test's) asks through the lookup */
    return (runningFolders ?? pc().running)?.problem() ?? null;
}

/** Why a file the page reads besides the block file can't be used, or null: the gate asks it
 * here, so a file the page reads can't be left out of the reader (SETTINGS-367). It is asked at
 * every poll, so it never looks the folders up, and a question that throws is a refusal. */
export function damagedFileOf(control: PluginControl): string | null {
    try {
        return answersProblemOf(control) ?? foldersProblemOf(control);
    } catch (error) {
        /* Reported: the reader refuses and the Permissions page shows this reason. */
        return `the files can't be checked: ${error instanceof Error ? error.message : String(error)}`;
    }
}

/** The one question every reader and builder asks (SETTINGS-296): is this game's status Blocked
 * right now? A game no loaded plugin offers has no status: only its block or a damaged file
 * refuses it. */
export function gameIsBlocked(control: PluginControl, gameId: string): boolean {
    const pc = pcOnce(control);
    const offered = offeredGames(control, id => foldersOf(control, id, pc), gameId);
    if (offered.length === 0)
        return control.opts.blocks.gameRefused(gameId) || damagedFileOf(control) !== null;
    return permissionsListing(viewDepsOf(control, offered, pc)).games[0]?.status === 'blocked';
}

/* what the page's listing and the one-game status both read: the same stores, asked the same way */
function viewDepsOf(
    control: PluginControl,
    offered: OfferedGame[],
    pc: PcOnce,
): PermissionViewDeps {
    const { consent } = control.opts;
    return {
        blocks: control.opts.blocks,
        answers: () => answersOf(control),
        paused: gameId => consent?.mapBuildPaused(gameId) ?? false,
        games: () => offered,
        coversAllBuilds: (pluginId, gameId) => allowCoversAll(control, pluginId, gameId),
        resolveFolder: resolverOf(pc),
        foldersProblem: () => foldersProblemOf(control, pc),
    };
}

/* an Allow kept for some builds only is not an Allow for the game (SETTINGS-255), leaving out a
 * Windows program nothing has answered yet (SETTINGS-610) */
function allowCoversAll(control: PluginControl, pluginId: string, gameId: string): boolean {
    const { consent, consents } = control.opts;
    const entries = consent
        ? consent.entriesOf(pluginId, gameId)
        : (consents?.now().entries ?? []).filter(
              e => e.pluginId === pluginId && e.gameId === gameId,
          );
    const covered = new Set(entries.filter(e => e.answer === 'allow').flatMap(e => e.builds));
    const game = control
        .manifests()
        .find(p => p.manifest.id === pluginId)
        ?.manifest.games.find(g => g.id === gameId);
    /* a Windows program with no answer of its own isn't one of the builds an Allow must cover: it
     * asks when it is started (SETTINGS-610), and until then there is nothing to press */
    const answered = new Set(entries.flatMap(e => e.builds));
    const windowsPc = pcIsWindows();
    /* and on a Windows PC a Linux build can't run, and the disc search never finds a cartridge's
     * image (only a file named by MABEL_DISC could still ask): not waited for (SETTINGS-667) */
    const listed = game?.builds ?? [];
    const imageAsks = !windowsPc || (game !== undefined && hasDiscToFind(game));
    return (
        /* an update that replaced the allowed .exe leaves nothing listed covered */
        listed.some(b => covered.has(b.id)) &&
        listed
            .filter(b => !(windowsPc && isLinuxProgram(b)))
            .filter(b => imageAsks || b.kind !== 'image')
            .filter(b => answered.has(b.id) || !isWindowsProgram(b))
            .every(b => covered.has(b.id))
    );
}

/* a program build the manifest writes as one and doesn't name `*.exe`; an image or a build with no
 * kind written may be read inside an emulator, which runs anywhere */
const isLinuxProgram = (build: { name?: string; kind?: string }): boolean =>
    build.kind === 'program' && !isWindowsProgram(build);

/* a folder's real path as the builds see it: a link beside the folder it leads to is one folder */
const resolverOf = (pc: () => PcGameFolders) => (folder: string, source?: FolderNameSource) =>
    resolvedFolder(folder, pc(), source);

/** The files question for one game whose permissions were removed, worded for that game. */
export const filesAgainQuestion = (manifest: PluginManifest, gameId: string): string =>
    reviewAgain(shownText(manifest.games.find(g => g.id === gameId)?.title ?? gameId));

/** The player's yes to a plugin's files, for the game the question was asked for: that game's "agree
 * again" mark is cleared and no sibling's (SETTINGS-292). Without a game no mark is cleared. */
export function acceptFiles(
    control: PluginControl,
    answer: { pluginId: string; shown: readonly FileGrant[]; gameId: string | undefined },
): string | null {
    const { pluginId, shown, gameId } = answer;
    const { plugins, hidden } = control.loadedPlugins();
    const plugin = [...plugins, ...hidden].find(p => p.manifest.id === pluginId);
    if (!plugin) return `no plugin ${pluginId}`;
    const { manifest } = plugin;
    if (gameId !== undefined && !manifest.games.some(g => g.id === gameId))
        return `${shownText(manifest.name)} doesn't offer that game`;
    const problem = control.opts.fileGrants.accept(manifest, shown);
    if (problem !== null) return problem;
    return control.permissions.filesAgreed(gameId === undefined ? [] : [gameId]);
}

/** What the Permissions page is sent: every game a loaded plugin offers, with its status. With no
 * desk nothing is answered, so a game asks first (never Allowed by default). */
export function permissionListing(control: PluginControl): PermissionsListing {
    const pc = pcOnce(control);
    const offered = offeredGames(control, id => foldersOf(control, id, pc));
    return permissionsListing(viewDepsOf(control, offered, pc));
}

/** The same list for the page, made from the look at the disk the plugin list shares: the disk is
 * looked at off the event loop, each thing once (SETTINGS-701, 862). It is no older than that look
 * (SETTINGS-679); the player's own answers are read after the wait. */
export async function answerPermissions(control: PluginControl): Promise<PermissionsListing> {
    const look = await control.looks.current(() => askOf(control));
    const offered = offeredGames(control, id => foldersFromLook(control, look, id));
    return permissionsListing(viewDepsOf(control, offered, () => look.pc));
}

/* a missing desk is a refusal (fail closed): only a test control that says so builds without one */
function mayBuildByItself(control: PluginControl, gameId: string): boolean {
    if (control.opts.consent === undefined) return control.opts.buildsWithoutDesk === true;
    return permissionListing(control).games.some(
        g => g.gameId === gameId && (g.status === 'allowed' || g.status === 'partly-allowed'),
    );
}

/** The Permissions page's routes, over the control's one write function (SETTINGS-278). */
export const permissionRoutesOf = (control: PluginControl): Route[] =>
    permissionRoutes({
        writer: control.permissions,
        known: gameId => control.ownerOf(gameId) !== undefined,
        listing: () => answerPermissions(control),
        log: line => control.opts.log(line),
    });

/** The old plugin-wide switch, kept while an older page may be open (SETTINGS-281): it moves every
 * game of the plugin through the one write function. */
export function setPluginFeature(
    control: PluginControl,
    pluginId: string,
    feature: PluginFeature,
    on: boolean,
): string | null {
    const plugin = control.manifests().find(p => p.manifest.id === pluginId);
    if (!plugin) return `no plugin ${pluginId}`;
    /* map building turned on asks first (FILES-11) */
    if (feature === 'assets' && on) {
        const problem = control.filesProblem(plugin.manifest);
        if (problem) return problem;
    }
    const gameIds = plugin.manifest.games.map(g => g.id);
    return feature === 'live'
        ? control.permissions.setPluginLive(pluginId, gameIds, on)
        : control.permissions.setPluginMaps(pluginId, gameIds, on);
}

/** Moves what the old plugin-wide switches held to each game, as far as it can now; a reason it
 * couldn't goes to the journal, and the held switches keep their games off until it can. */
export function reconcilePermissions(control: PluginControl): void {
    /* a control that reads the answers itself is the launch wrapper's or a command's, never the
     * daemon's: a second writer of the store would share its .tmp file (SETTINGS-352) */
    if (control.opts.consents !== undefined) return;
    const why = control.permissions.reconcile(false);
    if (why !== null) control.opts.log(`[permissions] not moved to each game yet: ${why}`);
    const now = control.opts.blocks.now();
    /* while the switches can't be read nothing is added to them: every folder is off (SETTINGS-78) */
    if (now.kind === 'problem') return;
    const pc = control.opts.gameFolders();
    const { blocks, log } = control.opts;
    saveLinkTargets({ blocks, log, linkTarget: f => linkTarget(f, pc) }, now.folders);
}

/** Why a build of `gameId` from `folder` may not start, or null: maps held, the first-time prompt
 * paused, the folder or the game blocked (MAP-83), or the files not yet agreed (SETTINGS-276). */
export function startRefusal(
    control: PluginControl,
    start: { owner: PluginManifest; gameId: string; folder: string; how: 'player' | 'launch' },
): string | null {
    const { owner, gameId, folder, how } = start;
    const { blocks, consent } = control.opts;
    /* a build nobody pressed Build for waits until the game's status says it may read (SETTINGS-277) */
    if (how === 'launch' && !mayBuildByItself(control, gameId))
        return 'nothing is built by itself until you decide what its plugin may read';
    /* whoever pressed it: a game whose status is Blocked is not read for a build (SETTINGS-296) */
    const damaged = blocks.problem() ?? damagedFileOf(control);
    if (damaged !== null) return damaged;
    if (gameIsBlocked(control, gameId)) return 'reading that game is blocked';
    if (control.mapsHeld({ pluginId: owner.id, gameId }))
        return 'this game’s folders are off in Permissions';
    const paused = pausedProblem(consent, gameId);
    if (paused) return paused;
    const pc = control.opts.gameFolders();
    const blocked = blocks.folderProblem(folder, folderResolver(pc));
    if (blocked) return blocked;
    /* blocked while the folder lookup was awaited, too (MAP-83) */
    if (blocks.gameRefused(gameId)) return 'reading that game is blocked';
    return control.filesProblem(owner, gameId);
}

export function permissionHostOf(control: PluginControl): PermissionHost {
    const { opts } = control;
    return {
        blocks: opts.blocks,
        desk: opts.consent,
        offered: gameId => {
            const owner = control.ownerOf(gameId);
            return owner
                ? { pluginId: owner.id, hasMaps: control.loadedPlugins().assets.has(gameId) }
                : null;
        },
        foldersOf: gameId => foldersOf(control, gameId, pcOnce(control)),
        /* held for as long as the control: the folders are asked at each call */
        resolveFolder: resolverOf(() => opts.gameFolders()),
        nameOnScreen: dir => nameOnScreen(dir, opts.gameFolders()),
        linkTarget: folder => linkTarget(folder, opts.gameFolders()),
        loadedGames: () =>
            control.manifests().map(p => ({
                pluginId: p.manifest.id,
                gameIds: p.manifest.games.map(g => g.id),
            })),
        foldersKnown: () => opts.gameFolders().buildFoldersProblem === null,
        forgetFolders: gameId => opts.gameFolders().running?.forgetGame(gameId),
        foldersProblem: () => foldersProblemOf(control),
        snapshot: () => snapshotFiles(opts.blocks.configDir, PERMISSION_FILES),
        legacy: new LegacyFiles(opts.blocks.configDir, line => opts.log(line)),
        changed: () => {
            opts.consent?.refresh();
            opts.onLiveSources(control.liveSources(), control.blockedSources());
        },
        log: line => opts.log(line),
    };
}
