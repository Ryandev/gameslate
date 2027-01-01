import fs from 'node:fs';
import path from 'node:path';
import { writePrivateFileOrThrow } from '../config/boundaries.js';
import type { PcGameFolders } from '../game-folders/game-folders.js';
import type { ReadableInputs } from '../game-folders/input-folders.js';
import { offDirs, withoutOff } from '../game-folders/switched-off.js';
import { GamePermissions, recordOf, type GameRecord } from './game-permissions.js';
import {
    BLOCKS_FILE as FILE,
    BLOCKS_UNWRITABLE,
    MAX_BLOCKS,
    MAX_FOLDER,
    MAX_GAME_ID,
    errorText,
    loadBlocks as load,
    type Blocks,
} from './reading-blocks-file.js';

export {
    BLOCKS_DAMAGED,
    BLOCKS_UNREADABLE,
    BLOCKS_UNWRITABLE,
    MAX_BLOCKS,
    readBlocksFile,
} from './reading-blocks-file.js';

/*
 * What the player blocked Mabel from reading (docs/specs/settings.md, SETTINGS-73..77, 264):
 * a game's switches are in the per-game store (`permissions.json`), and the folders map builds may
 * not use, as the cog offers them, are in `<configDir>/reading-blocks.json`. Both are read at each
 * use so a fix by hand takes effect at once; either one that can't be used blocks everything
 * (SETTINGS-76, 265). The file's old game list is read by the migration only.
 */

/** A folder's real path (links followed), or its name as written when that can't be had. */
export type FolderResolver = (folder: string, source?: 'device' | 'saved') => string;

export const FOLDER_BLOCKED = 'that folder is blocked in Settings';

/** Whether "build no maps" stands for the game: its own hold, or its plugin's old plugin-wide one
 * (SETTINGS-286, 670). The views and the build's refusal ask here, so they agree. */
export const mapsHeldFor = (
    now: Extract<BlocksNow, { kind: 'ok' }>,
    pluginId: string,
    gameId: string,
): boolean => now.noMaps.has(gameId) || now.heldAssets.has(pluginId);

/** Whether `folder` is blocked: named in the file, or the same real folder under another name (a
 * link beside the folder it leads to), so a block can't be walked around (SETTINGS-76). */
export function folderIsBlocked(
    blocked: ReadonlySet<string>,
    folder: string,
    resolve: FolderResolver = name => name,
): boolean {
    if (blocked.has(folder)) return true;
    const real = resolve(folder);
    /* a name in the file is read as saved: it may be an older build's unsalted alias (GAMEDIR-44) */
    return [...blocked].some(b => resolve(b, 'saved') === real);
}

/** What the screens say of a blocked game that is running (SETTINGS-74). */
export const notReadNotice = (title: string, problem: string | null = null) =>
    problem === null
        ? `Not read: ${title} is blocked in Settings.`
        : `Not read: ${title}. ${problem}.`;

/** The blocks as read just now: the lists, or why they can't be used. */
export type BlocksNow =
    | {
          kind: 'ok';
          /** games whose main switch is off (the per-game store, SETTINGS-264) */
          games: ReadonlySet<string>;
          folders: ReadonlySet<string>;
          /** games whose "Follow the game live" is off */
          liveOff: ReadonlySet<string>;
          /** games whose files must be agreed again (SETTINGS-276) */
          filesAgain: ReadonlySet<string>;
          /** plugins whose old plugin-wide switch is held until each game is written (SETTINGS-270) */
          heldLive: ReadonlySet<string>;
          heldAssets: ReadonlySet<string>;
          /** games with "build no maps" kept for them (SETTINGS-670) */
          noMaps: ReadonlySet<string>;
      }
    | { kind: 'problem'; reason: string };

/* a list with `name` on it once */
const withName = (list: readonly string[], name: string): readonly string[] =>
    list.includes(name) ? list : [...list, name];

/** The folders a player blocked live in `reading-blocks.json`; the per-game switches live in
 * `permissions.json`, which this reads and (through setGame) writes, so every reader of the blocks
 * sees them (docs/specs/settings.md, SETTINGS-264). */
export class ReadingBlocks {
    private readonly file: string;
    /** the per-game store this reads at each use */
    readonly permissions: GamePermissions;
    /* the last problem logged: it is read at every poll, the log says it once */
    private logged: string | null = null;

    constructor(
        readonly configDir: string,
        private readonly log: (line: string) => void,
    ) {
        this.file = path.join(configDir, FILE);
        this.permissions = new GamePermissions(configDir, log);
    }

    /** One read of the files. Either file unusable is a problem: nothing is read. */
    now(): BlocksNow {
        const loaded = load(this.file);
        if (loaded.kind === 'problem') {
            const line = `${loaded.reason} (${this.file}: ${loaded.detail})`;
            if (line !== this.logged) this.log(line);
            this.logged = line;
            return { kind: 'problem', reason: loaded.reason };
        }
        this.logged = null;
        const perms = this.permissions.now();
        if (perms.kind === 'problem') return perms;
        const { games, held } = perms.content;
        const where = (pick: (r: GameRecord) => boolean) =>
            new Set([...games].filter(([, r]) => pick(r)).map(([id]) => id));
        const heldBy = (feature: 'live' | 'assets') =>
            new Set([...held].filter(([, f]) => f.has(feature)).map(([id]) => id));
        return {
            kind: 'ok',
            games: where(r => !r.read),
            folders: new Set(loaded.blocks.folders),
            liveOff: where(r => !r.live),
            filesAgain: where(r => r.filesAgain),
            heldLive: heldBy('live'),
            heldAssets: heldBy('assets'),
            noMaps: new Set(perms.content.noMaps ?? []),
        };
    }

    /** Why nothing may be read or built, or null. */
    problem(): string | null {
        const now = this.now();
        return now.kind === 'problem' ? now.reason : null;
    }

    /** Whether reading `gameId` is refused: blocked, or the file can't be used. */
    gameRefused(gameId: string): boolean {
        const now = this.now();
        return now.kind === 'problem' || now.games.has(gameId);
    }

    /** Why a build from `folder` is refused (blocked, or the file can't be used), or null. */
    folderProblem(folder: string, resolve?: FolderResolver): string | null {
        const now = this.now();
        if (now.kind === 'problem') return now.reason;
        return folderIsBlocked(now.folders, folder, resolve) ? FOLDER_BLOCKED : null;
    }

    /** What is read from a folder without the switched-off ones inside it (FILES-43), or why nothing is. */
    withoutOff<R extends ReadableInputs>(
        read: R,
        pc: PcGameFolders,
    ): (R & { leftOut: boolean }) | string {
        const now = this.now();
        return now.kind === 'problem' ? now.reason : withoutOff(read, offDirs(now.folders, pc), pc);
    }

    /** Blocks or allows a game. Returns the reason it wasn't kept, or null. `offered` says a loaded
     * plugin names the game: only those can be newly blocked (SETTINGS-77). */
    setGame(gameId: string, blocked: boolean, offered: boolean): string | null {
        if (blocked && !offered) return 'nothing offers that game';
        return this.setRecord(gameId, record => ({ ...record, read: !blocked }));
    }

    /**
     * Changes a game's per-game record (the main switch, live, filesAgain) in the store and returns
     * the reason it wasn't kept, or null. A damaged folder file refuses it too: while either file
     * is damaged nothing can change (SETTINGS-265).
     */
    setRecord(gameId: string, change: (record: GameRecord) => GameRecord): string | null {
        if (gameId.length > MAX_GAME_ID) return 'that name is too long';
        const folders = load(this.file);
        if (folders.kind === 'problem') return folders.reason;
        const perms = this.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        const before = recordOf(perms.content, gameId);
        const after = change(before);
        /* nothing to change: the store stays as it is (a first change is what writes it) */
        if (
            after.read === before.read &&
            after.live === before.live &&
            after.filesAgain === before.filesAgain
        )
            return null;
        return this.permissions.write({
            ...perms.content,
            games: new Map(perms.content.games).set(gameId, after),
        });
    }

    /** Blocks or allows a folder the cog offers. */
    setFolder(folder: string, blocked: boolean, offered: boolean): string | null {
        /* while the per-game store is damaged no switch changes (SETTINGS-265) */
        const perms = this.permissions.now();
        if (perms.kind === 'problem') return perms.reason;
        return this.change('folders', { name: folder, blocked, offered }, MAX_FOLDER);
    }

    private change(
        kind: keyof Blocks,
        want: { name: string; blocked: boolean; offered: boolean },
        maxName: number,
    ): string | null {
        const { name, blocked, offered } = want;
        const loaded = load(this.file);
        if (loaded.kind === 'problem') return loaded.reason;
        const list = loaded.blocks[kind];
        if (blocked && !offered)
            return `nothing offers that ${kind === 'games' ? 'game' : 'folder'}`;
        if (blocked && name.length > maxName) return 'that name is too long';
        const next = blocked ? withName(list, name) : list.filter(other => other !== name);
        if (next.length > MAX_BLOCKS) return `at most ${MAX_BLOCKS} blocks are kept`;
        try {
            /* a file another reader sees whole or not changed: never a half-written one, which
             * would read as damaged and block everything */
            const text = `${JSON.stringify({ ...loaded.blocks, [kind]: next }, null, 2)}\n`;
            writePrivateFileOrThrow(this.configDir, `${this.file}.tmp`, text);
            fs.renameSync(`${this.file}.tmp`, this.file);
        } catch (e) {
            /* Reported: a block that wasn't kept is said, never shown as kept */
            this.log(`${BLOCKS_UNWRITABLE} (${this.file}: ${errorText(e)})`);
            return BLOCKS_UNWRITABLE;
        }
        return null;
    }
}
