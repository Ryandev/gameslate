import fs from 'node:fs';
import { parserWords } from './reading-consents.js';
import path from 'node:path';
import { z } from 'zod';
import { writePrivateFileOrThrow } from '../config/boundaries.js';

/*
 * What the player blocked GameSlate from reading (docs/specs/settings.md, SETTINGS-73..77): games,
 * by game id, and folders map builds may not use, as the cog offers them. Kept in
 * `<configDir>/reading-blocks.json`, read at each use so the launch wrapper, a separate process,
 * sees a block within a second and a fix by hand takes effect at once. An absent file is nothing
 * blocked (first run); one that can't be read or doesn't parse blocks everything, never reads as
 * nothing blocked (SETTINGS-76).
 */

const FILE = 'reading-blocks.json';

/** The most entries it keeps (SETTINGS-76): a block only names something a plugin offers, so this is
 * far above any real list. */
export const MAX_BLOCKS = 500;
const MAX_GAME_ID = 200;
const MAX_FOLDER = 1000;

const BlocksSchema = z.object({
    games: z.array(z.string().min(1).max(MAX_GAME_ID)).max(MAX_BLOCKS),
    folders: z.array(z.string().min(1).max(MAX_FOLDER)).max(MAX_BLOCKS),
});
type Blocks = z.infer<typeof BlocksSchema>;

/** Why nothing is read while the file can't be used, in fixed words: the path and the parser's
 * text go to the log. */
export const BLOCKS_UNREADABLE =
    "Can't read what you blocked GameSlate from reading: can't be read";
export const BLOCKS_DAMAGED = "Can't read what you blocked GameSlate from reading: damaged";
export const BLOCKS_UNWRITABLE = "Can't save what you blocked GameSlate from reading";

/** A folder's real path (links followed), or its name as written when that can't be had. */
export type FolderResolver = (folder: string) => string;

export const FOLDER_BLOCKED = 'that folder is blocked in Settings';

/** Whether `folder` is blocked: named in the file, or the same real folder under another name (a
 * link beside the folder it leads to), so a block can't be walked around (SETTINGS-76). */
export function folderIsBlocked(
    blocked: ReadonlySet<string>,
    folder: string,
    resolve: FolderResolver = name => name,
): boolean {
    if (blocked.has(folder)) return true;
    const real = resolve(folder);
    return [...blocked].some(b => resolve(b) === real);
}

/** What the screens say of a blocked game that is running (SETTINGS-74). */
export const notReadNotice = (title: string, problem: string | null = null) =>
    problem === null
        ? `Not read: ${title} is blocked in Settings.`
        : `Not read: ${title}. ${problem}.`;

type Read = { kind: 'ok'; blocks: Blocks } | { kind: 'problem'; reason: string; detail: string };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const NONE: Blocks = { games: [], folders: [] };

function load(file: string): Read {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        /* Recovered: no file is the first run, nothing blocked */
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { kind: 'ok', blocks: NONE };
        return { kind: 'problem', reason: BLOCKS_UNREADABLE, detail: errorText(e) };
    }
    let detail: string;
    try {
        const parsed = BlocksSchema.safeParse(JSON.parse(text));
        if (parsed.success) return { kind: 'ok', blocks: parsed.data };
        const issue = parsed.error.issues[0];
        detail = issue ? `${issue.code} at ${issue.path.join('.') || 'the top'}` : 'invalid';
    } catch (e) {
        /* Reported: the file is damaged, which blocks everything and says why */
        detail = parserWords(e);
    }
    return { kind: 'problem', reason: BLOCKS_DAMAGED, detail };
}

/** The blocks as read just now: the lists, or why they can't be used. */
export type BlocksNow =
    | { kind: 'ok'; games: ReadonlySet<string>; folders: ReadonlySet<string> }
    | { kind: 'problem'; reason: string };

export class ReadingBlocks {
    private readonly file: string;
    /* the last problem logged: it is read at every poll, the log says it once */
    private logged: string | null = null;

    constructor(
        private readonly configDir: string,
        private readonly log: (line: string) => void,
    ) {
        this.file = path.join(configDir, FILE);
    }

    /** One read of the file. */
    now(): BlocksNow {
        const loaded = load(this.file);
        if (loaded.kind === 'ok') {
            this.logged = null;
            return {
                kind: 'ok',
                games: new Set(loaded.blocks.games),
                folders: new Set(loaded.blocks.folders),
            };
        }
        const line = `${loaded.reason} (${this.file}: ${loaded.detail})`;
        if (line !== this.logged) this.log(line);
        this.logged = line;
        return { kind: 'problem', reason: loaded.reason };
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

    /** Blocks or allows a game. Returns the reason it wasn't kept, or null. `offered` says a loaded
     * plugin names the game: only those can be newly blocked (SETTINGS-77). */
    setGame(gameId: string, blocked: boolean, offered: boolean): string | null {
        return this.change('games', { name: gameId, blocked, offered }, MAX_GAME_ID);
    }

    /** Blocks or allows a folder the cog offers. */
    setFolder(folder: string, blocked: boolean, offered: boolean): string | null {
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
        const next = blocked
            ? list.includes(name)
                ? list
                : [...list, name]
            : list.filter(n => n !== name);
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

/** What `reading-blocks.json` holds, read on its own (the migration reads its old game list,
 * SETTINGS-266): the lists, or why it can't be used. Logs nothing. */
export function readBlocksFile(
    configDir: string,
):
    | { kind: 'ok'; games: string[]; folders: string[] }
    | { kind: 'problem'; reason: string; detail: string } {
    const loaded = load(path.join(configDir, FILE));
    return loaded.kind === 'ok' ? { kind: 'ok', ...loaded.blocks } : loaded;
}
