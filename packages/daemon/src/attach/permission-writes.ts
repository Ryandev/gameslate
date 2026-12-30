import { saveLinkTargets } from './link-targets.js';
import type { ConsentDesk } from './consent-desk.js';
import { recordOf } from './game-permissions.js';
import type { LegacyMirror } from './legacy-mirror.js';
import { MapsHolds } from './maps-holds.js';
import {
    addHeld,
    applyHeldLive,
    dropHeld,
    isHeld,
    type LoadedGames,
} from './permission-migration.js';
import {
    folderIsBlocked,
    mapsHeldFor,
    type BlocksNow,
    type FolderResolver,
    type ReadingBlocks,
} from './reading-blocks.js';

/*
 * The one way a permission changes (docs/specs/settings.md, SETTINGS-260 to 263, 258, 259, 272 to
 * 276, 280): every route, new or old, ends here. A change is written, read back, and only when the
 * read-back is what was asked does it refresh the consent desk and push the sources to the readers.
 * A change that did not hold returns its reason and tells nobody anything. No switch records an Allow.
 */

export const NOT_OFFERED = 'nothing offers that game';
export const NOT_THIS_GAMES_FOLDER = "that isn't a folder this game's maps are built from";
export const NOT_KEPT = "That change didn't hold: it was not kept";
export const GAME_UNKNOWN = 'GameSlate knows nothing of that game';
export const MIXED_LIVE =
    'Some of its games are set on their own: use each game’s switch in Permissions';

/** What the writer asks of the daemon around it. */
export interface PermissionHost {
    blocks: ReadingBlocks;
    /** the first-time prompt's desk: its answers and its session; absent, nothing asks */
    desk: Pick<ConsentDesk, 'forgetGame' | 'forgotten' | 'answers'> | undefined;
    /** the loaded plugin that offers the game, or null */
    offered(gameId: string): { pluginId: string; hasMaps: boolean } | null;
    /** the folders the cog offers this game's maps to be built from (none for a game with no maps) */
    foldersOf(gameId: string): readonly string[];
    /** a folder's real path: one folder under two names is one switch, as a build sees it */
    resolveFolder: FolderResolver;
    /** how a saved real folder is named to a device: this start's alias, never the path (GAMEDIR-07) */
    nameOnScreen(dir: string): string;
    /** the real folder a name reaches through a link, or null when the name is the folder's own */
    linkTarget(folder: string): string | null;
    /** the plugins that are loaded, with their games */
    loadedGames(): readonly LoadedGames[];
    /** whether the PC has answered where its game folders are (a hold on maps waits for it) */
    foldersKnown(): boolean;
    /** forgets the folders agreed for a game; throws on a damaged record */
    forgetFolders: ((gameId: string) => void) | undefined;
    /** why the record of agreed folders can't be used, or null */
    foldersProblem(): string | null;
    /** the old files an older build still reads: reductions are added to them (SETTINGS-295) */
    legacy: LegacyMirror;
    /** copies the files a multi-step change touches; the returned function puts them back (SETTINGS-284) */
    snapshot(): () => void;
    /** after a change that held: the desk asks again, the readers are given what is left */
    changed(): void;
    /** the PC's journal */
    log(line: string): void;
}

const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class PermissionWriter {
    private readonly holds: MapsHolds;

    constructor(private readonly host: PermissionHost) {
        this.holds = new MapsHolds(host, {
            blockFolder: folder => this.blockFolder(folder, true),
            mirrored: mirror => this.mirrored(mirror),
            dropHold: pluginId => this.dropHold(pluginId, 'assets'),
        });
    }

    /** Writes, then checks `held` against what is read back, then (only then) tells everyone. */
    private commit(
        what: string,
        step: () => string | null,
        held: (now: Extract<BlocksNow, { kind: 'ok' }>) => boolean,
        /** what only a change that held may do: the desk and the screens learn of it (SETTINGS-261) */
        after: () => void = () => {},
    ): string | null {
        /* the one pre-check every entry point shares: no file a switch depends on may be damaged */
        const unusable = this.unusable();
        if (unusable !== null) return unusable;
        /* all or nothing: a step that fails, or a store that reads back wrong, puts every file back
         * (SETTINGS-284) */
        let putBack: () => void;
        try {
            putBack = this.host.snapshot();
        } catch (e) {
            /* Reported: a file that can't be copied first can't be put back, so nothing is changed and
             * the player is told it was not kept; the journal says so without the error's text, which
             * can hold a path */
            void e;
            this.host.log(`[permissions] ${what}: not started, a file could not be copied first`);
            return NOT_KEPT;
        }
        let problem: string | null;
        try {
            problem = this.attempt(step, held);
        } catch (e) {
            /* Reported: an exception in the middle of a change is rethrown (the route answers 500 and
             * logs a fixed line), but only after every file is put back as it was */
            putBack();
            throw e;
        }
        if (problem !== null) {
            putBack();
            return problem;
        }
        this.host.log(`[permissions] ${what}`);
        after();
        this.host.changed();
        return null;
    }

    /* The mirror into the old files runs only once the store itself is written: until then the
     * migration reads the old files, and would read its own mirror back (SETTINGS-295). */
    private mirrored(mirror: () => string | null): string | null {
        const perms = this.host.blocks.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        return perms.stored ? mirror() : null;
    }

    private attempt(
        step: () => string | null,
        held: (now: Extract<BlocksNow, { kind: 'ok' }>) => boolean,
    ): string | null {
        const problem = step() ?? this.host.blocks.permissions.rememberLegacy();
        if (problem !== null) return problem;
        const now = this.host.blocks.now();
        if (now.kind === 'problem') return now.reason;
        return held(now) ? null : NOT_KEPT;
    }

    /** "Let GameSlate read this game". Turning it on forgets a Never and nothing else, so the
     * game asks first; it never records an Allow (SETTINGS-258, 259). */
    setRead(gameId: string, on: boolean): string | null {
        const offered = this.host.offered(gameId) !== null;
        /* only a game a plugin offers can be newly blocked; any name can be allowed again (SETTINGS-77) */
        if (!on && !offered) return NOT_OFFERED;
        return this.commit(
            `${gameId}: read ${on ? 'on' : 'off'}`,
            () => {
                const refused = on ? this.forgetAnswers(gameId, 'nevers') : null;
                const written = refused ?? this.host.blocks.setGame(gameId, !on, offered);
                /* an older build reads its own block list (SETTINGS-295) */
                return (
                    written ?? (on ? null : this.mirrored(() => this.host.legacy.blockGame(gameId)))
                );
            },
            now => now.games.has(gameId) === !on && (!on || this.answersOf(gameId, ['allow'])),
            () => (on ? this.host.desk?.forgotten(gameId, 'nevers') : undefined),
        );
    }

    /** "Follow the game live". */
    setLive(gameId: string, on: boolean): string | null {
        const offered = this.host.offered(gameId);
        if (offered === null) return NOT_OFFERED;
        const { pluginId } = offered;
        return this.commit(
            `${gameId}: live ${on ? 'on' : 'off'}`,
            () =>
                (on ? this.releaseLiveHold(pluginId, gameId) : null) ??
                this.host.blocks.setRecord(gameId, r => ({ ...r, live: on })) ??
                (on ? null : this.mirrored(() => this.host.legacy.switchOff(pluginId, 'live'))),
            now => now.liveOff.has(gameId) === !on && (!on || !now.heldLive.has(pluginId)),
        );
    }

    /* The player switched a game of a plugin whose old live switch is held off back on: the choice
     * ends the hold, and every other game the plugin offers stays off, as the hold had them (the
     * same as the maps hold, SETTINGS-286, 298). Nothing happens for a plugin with no hold. */
    private releaseLiveHold(pluginId: string, chosen: string): string | null {
        const perms = this.host.blocks.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        if (!isHeld(perms.content, pluginId, 'live')) return null;
        const others = (
            this.host.loadedGames().find(p => p.pluginId === pluginId)?.gameIds ?? []
        ).filter(id => id !== chosen);
        const games = new Map(perms.content.games);
        for (const id of others) games.set(id, { ...recordOf(perms.content, id), live: false });
        return this.host.blocks.permissions.write({
            ...perms.content,
            games,
            held: dropHeld(perms.content, pluginId, 'live').held,
        });
    }

    /** One folder's switch for a game's maps. The folder must be one the cog offers this game. */
    setFolder(gameId: string, folder: string, on: boolean): string | null {
        const offered = this.host.offered(gameId);
        if (offered === null) return NOT_OFFERED;
        if (!this.host.foldersOf(gameId).includes(folder)) return NOT_THIS_GAMES_FOLDER;
        return this.setFolderNamed(folder, !on, true, gameId);
    }

    /* the games whose maps may be built from a folder, for the journal's line: ids, never the path */
    private gamesOffering(folder: string): string {
        const ids = this.host
            .loadedGames()
            .flatMap(p => p.gameIds)
            .filter(id => this.host.foldersOf(id).includes(folder));
        return ids.length > 0 ? ids.join(', ') : 'no game';
    }

    /* Switching a folder on ends the hold of every plugin that covers it, else the next pass blocks
     * it again: each one's other folders stay blocked, as the hold had them (SETTINGS-286). */
    private allowFolder(folder: string): string | null {
        return this.holds.releaseFor(folder) ?? this.clearNames(folder);
    }

    /* Blocks a folder; if that leaves every folder of a game blocked, "build no maps" now stands for
     * that game, so a folder offered to it later starts off too (SETTINGS-599, 670). It is the game's
     * own: another game of the plugin with a folder on keeps building. Switching one of the game's
     * folders on ends it (allowFolder). */
    private blockAndHold(folder: string, offered: boolean): string | null {
        const problem = this.blockFolder(folder, offered);
        if (problem !== null) return problem;
        const now = this.host.blocks.now();
        if (now.kind === 'problem') return now.reason;
        return this.holds.holdFullyOff(folder, f => this.isOff(now, f));
    }

    /** The player agreed to a folder for a game ("Use this folder", GAMEDIR-08): it is the choice of a
     * folder, so a hold on the game's maps ends for it, as switching it on would (SETTINGS-671).
     * `folders` are the names the game is offered now that it wasn't before. */
    folderAgreed(gameId: string, folders: readonly string[]): string | null {
        const offered = this.host.offered(gameId);
        const now = this.host.blocks.now();
        if (offered === null || now.kind === 'problem')
            return now.kind === 'problem' ? now.reason : null;
        if (!mapsHeldFor(now, offered.pluginId, gameId)) return null;
        for (const folder of folders) {
            const problem = this.setFolder(gameId, folder, true);
            if (problem !== null) return problem;
        }
        return null;
    }

    /* Switches a folder on under every name it is blocked by: a link beside the folder it leads to is
     * the same folder to a build, so leaving one name blocked would leave it off (#546 finding 7). */
    private clearNames(folder: string): string | null {
        const now = this.host.blocks.now();
        if (now.kind === 'problem') return now.reason;
        const real = this.host.resolveFolder(folder);
        /* a saved name is read as saved; a folder no plugin offers now is named to the page by this
         * start's alias, which must find its block too */
        const names = [...now.folders].filter(b => {
            const saved = this.host.resolveFolder(b, 'saved');
            return b === folder || saved === real || this.host.nameOnScreen(saved) === folder;
        });
        for (const name of names.length > 0 ? names : [folder]) {
            const problem = this.host.blocks.setFolder(name, false, true);
            if (problem !== null) return problem;
        }
        return null;
    }

    /* A block is saved under the folder's real path: the name the cog offers an agreed folder by
     * (`@…`) is new at each start, so a block saved under it would match nothing after a restart
     * (GAMEDIR-44). A name that is a link is saved with the folder it leads to, so the folder stays
     * off when the link goes or is moved (SETTINGS-297). The path stays in the file and never reaches
     * a screen or an answer. */
    private blockFolder(folder: string, offered: boolean): string | null {
        const name = folder.startsWith('@') ? this.host.resolveFolder(folder) : folder;
        if (name.startsWith('@')) return NOT_THIS_GAMES_FOLDER;
        const problem = this.host.blocks.setFolder(name, true, offered);
        const real = this.host.linkTarget(name);
        if (problem !== null || real === null) return problem;
        return this.host.blocks.setFolder(real, true, offered);
    }

    private isOff(now: Extract<BlocksNow, { kind: 'ok' }>, folder: string): boolean {
        return folderIsBlocked(now.folders, folder, this.host.resolveFolder);
    }

    /** A folder blocked or allowed by name, as the cog offers it (the old route; `offered` says some
     * game's maps may be built from it). */
    setFolderNamed(
        folder: string,
        blocked: boolean,
        offered: boolean,
        game?: string,
    ): string | null {
        const holders = blocked ? [] : this.holds.holdersOf(folder);
        const games = blocked ? [] : this.holds.gamesOfFolder(folder).map(g => g.gameId);
        return this.commit(
            `${game ?? this.gamesOffering(folder)}: folder ${blocked ? 'off' : 'on'}`,
            () => (blocked ? this.blockAndHold(folder, offered) : this.allowFolder(folder)),
            now =>
                this.isOff(now, folder) === blocked &&
                holders.every(id => !now.heldAssets.has(id)) &&
                games.every(id => !now.noMaps.has(id)),
        );
    }

    /** The old plugin-wide "Read the live game": each of the plugin's games' live switch, in one
     * write. */
    setPluginLive(pluginId: string, gameIds: readonly string[], on: boolean): string | null {
        return this.commit(
            `${gameIds.join(', ')}: live ${on ? 'on' : 'off'}`,
            () => {
                const perms = this.host.blocks.permissions.now();
                if (perms.kind === 'problem') return perms.reason;
                /* "on" must not undo what the player set game by game: only the state the old "off"
                 * leaves (every game off) is turned on, a mixed one is refused (SETTINGS-287) */
                const held = isHeld(perms.content, pluginId, 'live');
                const off = held
                    ? gameIds
                    : gameIds.filter(id => !recordOf(perms.content, id).live);
                if (on && off.length > 0 && off.length < gameIds.length) return MIXED_LIVE;
                const games = new Map(perms.content.games);
                for (const id of gameIds)
                    games.set(id, { ...recordOf(perms.content, id), live: on });
                /* off also stands as a hold, so a game added later is off too (SETTINGS-298) */
                const next = on
                    ? dropHeld(perms.content, pluginId, 'live')
                    : addHeld(perms.content, pluginId, 'live');
                return (
                    this.host.blocks.permissions.write({
                        ...perms.content,
                        games,
                        held: next.held,
                    }) ??
                    (on ? null : this.mirrored(() => this.host.legacy.switchOff(pluginId, 'live')))
                );
            },
            now =>
                gameIds.every(id => now.liveOff.has(id) === !on) &&
                now.heldLive.has(pluginId) === !on,
        );
    }

    /** The old plugin-wide maps switch: every folder its games' maps are built from. */
    setPluginMaps(pluginId: string, gameIds: readonly string[], on: boolean): string | null {
        /* "on" clears only folders no other plugin's game offers: a shared folder may be blocked for
         * another plugin's switch or by the player (SETTINGS-287) */
        const others = this.host
            .loadedGames()
            .filter(p => p.pluginId !== pluginId)
            .flatMap(p => p.gameIds.flatMap(id => this.host.foldersOf(id)));
        const folders = [...new Set(gameIds.flatMap(id => this.host.foldersOf(id)))].filter(
            f => !on || !others.includes(f),
        );
        return this.commit(
            `${gameIds.join(', ')}: maps ${on ? 'on' : 'off'}`,
            () => {
                for (const folder of folders) {
                    const problem = on ? this.clearNames(folder) : this.blockFolder(folder, true);
                    if (problem !== null) return problem;
                }
                /* "off" also stands as a hold, so a folder offered later is blocked too and nothing
                 * is built meanwhile (SETTINGS-286) */
                if (on) return this.dropHold(pluginId, 'assets') ?? this.holds.clearGames(gameIds);
                return (
                    this.holds.holdPlugin(pluginId) ??
                    this.mirrored(() => this.host.legacy.switchOff(pluginId, 'assets'))
                );
            },
            now =>
                folders.every(f => this.isOff(now, f) === !on) &&
                now.heldAssets.has(pluginId) === !on &&
                (!on || gameIds.every(id => !now.noMaps.has(id))),
        );
    }

    private dropHold(pluginId: string, feature: 'live' | 'assets'): string | null {
        const perms = this.host.blocks.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        if (!isHeld(perms.content, pluginId, feature)) return null;
        return this.host.blocks.permissions.write(dropHeld(perms.content, pluginId, feature));
    }

    /**
     * Remove permissions: afterwards the game is Asks first, whatever it was (SETTINGS-272). Its
     * answers, block, live switch and agreed folders go; folder blocks, maps, notes, pins, progress
     * and the plugin's file grant stay (273); a game with maps must have its files agreed again
     * (276). Pressing it twice is not an error (274). A damaged file refuses it before anything
     * changes (275).
     */
    remove(gameId: string): string | null {
        const offered = this.host.offered(gameId);
        if (offered === null && !this.isStored(gameId)) return GAME_UNKNOWN;
        return this.commit(
            `${gameId}: permissions removed`,
            () => {
                /* the plugin's old live hold ends with this game's choice; its other games stay off */
                const refused =
                    (offered ? this.releaseLiveHold(offered.pluginId, gameId) : null) ??
                    this.forgetAnswers(gameId, 'all') ??
                    this.forgetFolders(gameId);
                if (refused !== null) return refused;
                return this.host.blocks.setRecord(gameId, () => ({
                    read: true,
                    live: true,
                    filesAgain: offered?.hasMaps ?? false,
                }));
            },
            now =>
                !now.games.has(gameId) &&
                !now.liveOff.has(gameId) &&
                (offered === null || !now.heldLive.has(offered.pluginId)) &&
                this.answersOf(gameId, []),
            () => this.host.desk?.forgotten(gameId, 'all'),
        );
    }

    /* the read-back of the answers: what is kept for the game, as the desk lists it now, is only
     * `allowed` (none when empty): a store that said it forgot and kept the entry is not kept */
    private answersOf(gameId: string, allowed: readonly string[]): boolean {
        const rows = this.host.desk?.answers().answers ?? [];
        return rows.every(r => r.game.id !== gameId || allowed.includes(r.answer));
    }

    /* what was answered for a game, forgotten through the desk; the reason it couldn't be, or null */
    private forgetAnswers(gameId: string, which: 'all' | 'nevers'): string | null {
        try {
            /* the result says only whether anything was held: the change's one line is written once
             * it held, so it has no line of its own (SETTINGS-299) */
            void this.host.desk?.forgetGame(gameId, which);
        } catch (e) {
            /* Reported: the reason is returned to the player; a file that threw was not changed */
            return reasonOf(e);
        }
        return null;
    }

    private forgetFolders(gameId: string): string | null {
        try {
            this.host.forgetFolders?.(gameId);
        } catch (e) {
            /* Reported: the reason is returned to the player; a file that threw was not changed */
            return reasonOf(e);
        }
        return null;
    }

    /** The files of a plugin were agreed: its games no longer need them again (SETTINGS-276). */
    filesAgreed(gameIds: readonly string[]): string | null {
        const now = this.host.blocks.now();
        if (now.kind === 'problem') return now.reason;
        const due = gameIds.filter(id => now.filesAgain.has(id));
        if (due.length === 0) return null;
        /* through the shared commit: all of the games or none, one journal line, the readers told
         * (SETTINGS-353) */
        return this.commit(
            `${due.join(', ')}: files agreed`,
            () => {
                for (const id of due) {
                    const problem = this.host.blocks.setRecord(id, r => ({
                        ...r,
                        filesAgain: false,
                    }));
                    if (problem !== null) return problem;
                }
                return null;
            },
            ok => due.every(id => !ok.filesAgain.has(id)),
        );
    }

    /**
     * Turns what the old files held for a plugin that has loaded into per-game switches: its live
     * switch off becomes each game's, its maps switch off becomes each folder blocked (SETTINGS-267,
     * 268, 270). It only reduces, and does nothing the second time. Returns a reason, or null.
     */
    reconcile(announce: boolean): string | null {
        /* what an older GameSlate reduced since our last write comes in first (SETTINGS-295) */
        const absorbed = this.host.blocks.permissions.absorbLegacy();
        if (absorbed.kind === 'problem') return absorbed.reason;
        const moved = absorbed.kind === 'absorbed';
        const now = this.host.blocks.now();
        if (now.kind === 'problem') return now.reason;
        saveLinkTargets(this.host, now.folders);
        const loaded = this.host.loadedGames();
        /* the hold stays; only a plugin with a game not yet written off is moved (SETTINGS-298) */
        const live = loaded.filter(
            p => now.heldLive.has(p.pluginId) && p.gameIds.some(id => !now.liveOff.has(id)),
        );
        const maps = this.heldFoldersToBlock(now, loaded);
        if (live.length === 0 && maps.length === 0) {
            if (moved && announce) this.host.changed();
            return null;
        }
        for (const folder of new Set(maps)) {
            const problem = this.blockFolder(folder, true);
            if (problem !== null) return problem;
        }
        if (live.length > 0) {
            const perms = this.host.blocks.permissions.now();
            if (perms.kind === 'problem') return perms.reason;
            const problem = this.host.blocks.permissions.write(applyHeldLive(perms.content, live));
            if (problem !== null) return problem;
        }
        this.host.log('[permissions] the old plugin-wide switches were moved to each game');
        if (announce) this.host.changed();
        return null;
    }

    /* A maps hold (a plugin's old switch, or a game's own, SETTINGS-286, 670) waits for the PC's
     * folders, then blocks every folder of what it holds not yet blocked, now and at each later pass:
     * a folder offered later is blocked as it appears. It stands until the player switches one of
     * its folders on. */
    private heldFoldersToBlock(
        now: Extract<BlocksNow, { kind: 'ok' }>,
        loaded: readonly LoadedGames[],
    ): string[] {
        if (!this.host.foldersKnown()) return [];
        const plugins = loaded.filter(p => now.heldAssets.has(p.pluginId));
        const games = loaded.flatMap(p => p.gameIds).filter(id => now.noMaps.has(id));
        return [
            ...plugins.flatMap(p => this.holds.foldersOfPlugin(p.pluginId)),
            ...games.flatMap(id => this.host.foldersOf(id)),
        ].filter(f => !this.isOff(now, f));
    }

    private isStored(gameId: string): boolean {
        const now = this.host.blocks.permissions.now();
        return now.kind === 'ok' && now.content.games.has(gameId);
    }

    /** Why a change can't be made at all: a file it reads is damaged. */
    private unusable(): string | null {
        const now = this.host.blocks.now();
        if (now.kind === 'problem') return now.reason;
        const answers = this.host.desk?.answers();
        return answers?.problem ?? this.host.foldersProblem();
    }
}
