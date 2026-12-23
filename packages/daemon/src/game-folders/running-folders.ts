import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { isWithin, type PluginManifest } from '@gameslate/sdk';
import { candidateFolders, judgeRunningFolder, type ProgramView } from './running-folder.js';
import type { PcGameFolders } from './game-folders.js';
import { shown } from './game-folders.js';

/*
 * The folders the player agreed to build a game's maps from, and the one the PC has just found
 * (docs/specs/game-folder.md, GAMEDIR-07..11). `<configDir>/game-folders.json` is the only record
 * of an agreement; what the PC found lives in memory and is lost at restart, found again the
 * next time the game is seen.
 */

const FILE = 'game-folders.json';
/** most folders kept per game: a fifth agreement replaces the oldest (GAMEDIR-09) */
export const MAX_AGREED_PER_GAME = 4;
const MAX_GAMES = 200;

const Paths = z.array(z.string().min(1).max(4096)).max(MAX_AGREED_PER_GAME);
const RecordSchema = z.object({
    agreed: z.record(z.string().max(100), Paths),
    declined: z.record(z.string().max(100), z.array(z.string().max(4096)).max(50)),
});
type RecordFile = z.infer<typeof RecordSchema>;

export const FOLDERS_UNREADABLE =
    "Can't read the folders you agreed to build maps from: can't be read";
export const FOLDERS_DAMAGED = "Can't read the folders you agreed to build maps from: damaged";
export const FOLDERS_UNWRITABLE = "Can't save the folder you agreed to build maps from";
export const NOT_THE_OFFER = 'that folder is no longer the one offered';

type Read = { kind: 'ok'; file: RecordFile } | { kind: 'problem'; reason: string; detail: string };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function load(file: string): Read {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        /* Recovered: no record is a first run with nothing agreed; any other failure is a problem */
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { kind: 'ok', file: { agreed: {}, declined: {} } };
        return { kind: 'problem', reason: FOLDERS_UNREADABLE, detail: errorText(e) };
    }
    let detail: string;
    try {
        const parsed = RecordSchema.safeParse(JSON.parse(text));
        if (parsed.success) return { kind: 'ok', file: parsed.data };
        detail = parsed.error.issues[0]?.message ?? 'invalid';
    } catch (e) {
        /* Recovered: unparseable is returned as a 'damaged' problem, never read as empty */
        detail = errorText(e);
    }
    return { kind: 'problem', reason: FOLDERS_DAMAGED, detail };
}

/** The name a folder is known by outside the PC: a hash, so no path reaches a screen. */
export const folderAlias = (dir: string): string =>
    `@${crypto.createHash('sha256').update(dir).digest('hex').slice(0, 16)}`;

const own = (record: Record<string, string[]>, id: string): string[] =>
    Object.hasOwn(record, id) ? (record[id] ?? []) : [];

/** A folder the PC found a game running from, as GET /api/plugins shows it (GAMEDIR-07). */
export interface FoundFolder {
    /** what an answer names: changes whenever the folder found does */
    id: string;
    /** how a screen names it: `~/…` inside the home folder, else its last part */
    folder: string;
}

interface Found {
    id: string;
    candidate: string;
}

export class RunningFolders {
    private readonly file: string;
    private logged: string | null = null;
    private readonly found = new Map<string, Found>();

    constructor(
        private readonly configDir: string,
        private readonly log: (line: string) => void,
        /** the process's own file and environment, from the OS layer */
        private readonly view: (pid: number) => ProgramView,
    ) {
        this.file = path.join(configDir, FILE);
    }

    private read(): Read {
        const loaded = load(this.file);
        if (loaded.kind === 'ok') {
            this.logged = null;
            return loaded;
        }
        const line = `${loaded.reason} (${this.file}: ${loaded.detail})`;
        if (line !== this.logged) this.log(line);
        this.logged = line;
        return loaded;
    }

    /** Why nothing is offered from the record, or null (GAMEDIR-11). */
    problem(): string | null {
        const r = this.read();
        return r.kind === 'problem' ? r.reason : null;
    }

    /** The real folders the player agreed to for `gameId`; none while the record can't be read. */
    agreed(gameId: string): string[] {
        const r = this.read();
        return r.kind === 'ok' ? own(r.file.agreed, gameId) : [];
    }

    aliasOf = folderAlias;

    /** The real folder an alias names among everything agreed, or null. */
    resolve(alias: string): string | null {
        const r = this.read();
        if (r.kind !== 'ok') return null;
        const all = Object.values(r.file.agreed).flat();
        return all.find(d => folderAlias(d) === alias) ?? null;
    }

    /** A game's process was matched: looks where it runs from (GAMEDIR-01, 02) and keeps what it
     * finds in memory. Nothing is listed or read here. */
    seen(game: PluginManifest['games'][number], pid: number): void {
        const { candidates, notes } = candidateFolders(this.view(pid), game.dataFolderEnv);
        for (const note of notes) this.log(`[folders] ${game.id}: ${note}`);
        const [first] = candidates;
        if (!first) return;
        const old = this.found.get(game.id);
        if (old?.candidate === first.folder) return;
        this.found.set(game.id, { id: crypto.randomUUID(), candidate: first.folder });
    }

    /** The folder the PC found for the game, if it is still one to offer: judged again now, not
     * already agreed or declined, holding a file the plugin declares (GAMEDIR-04..06). */
    offer(
        game: PluginManifest['games'][number],
        pc: PcGameFolders,
        holds: (dir: string) => boolean,
    ): { found: FoundFolder; dir: string } | null {
        const found = this.found.get(game.id);
        const r = this.read();
        if (!found || r.kind !== 'ok') return null;
        const judged = judgeRunningFolder(found.candidate, pc);
        if (judged.kind !== 'ok') return null;
        if (this.holdsOwnFolder(judged.dir, pc)) return null;
        const known = [...own(r.file.agreed, game.id), ...own(r.file.declined, game.id)];
        if (known.includes(judged.dir) || !holds(judged.dir)) return null;
        return { found: { id: found.id, folder: shown(judged.dir, pc.homePath) }, dir: judged.dir };
    }

    /* GameSlate's own config folder, wherever it was put, or a folder holding it (GAMEDIR-04) */
    private holdsOwnFolder(dir: string, pc: PcGameFolders): boolean {
        try {
            const mine = pc.host.ruleForm(pc.host.realFolder(this.configDir));
            const there = pc.host.ruleForm(dir);
            return isWithin(there, mine) || isWithin(mine, there);
        } catch (e) {
            /* Recovered: a config folder that can't be resolved can't be judged: refused */
            void e;
            return true;
        }
    }

    /** The player's answer to the offer `id` (GAMEDIR-08): a reason when it isn't recorded. */
    answer(
        game: PluginManifest['games'][number],
        reply: { id: string; use: boolean },
        pc: PcGameFolders,
        holds: (dir: string) => boolean,
    ): string | null {
        const { id, use } = reply;
        const offered = this.offer(game, pc, holds);
        if (offered?.found.id !== id) return NOT_THE_OFFER;
        const r = this.read();
        if (r.kind !== 'ok') return r.reason;
        const key = use ? 'agreed' : 'declined';
        const had = own(r.file[key], game.id);
        const kept = [...had.filter(f => f !== offered.dir), offered.dir].slice(
            -(use ? MAX_AGREED_PER_GAME : 50),
        );
        if (!Object.hasOwn(r.file[key], game.id) && Object.keys(r.file[key]).length >= MAX_GAMES)
            return 'too many games have a remembered folder';
        const problem = this.save({ ...r.file, [key]: { ...r.file[key], [game.id]: kept } });
        if (problem === null) this.found.delete(game.id);
        return problem;
    }

    private save(file: RecordFile): string | null {
        try {
            fs.mkdirSync(this.configDir, { recursive: true, mode: 0o700 });
            const tmp = `${this.file}.tmp`;
            fs.writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
            fs.renameSync(tmp, this.file);
        } catch (e) {
            /* Recovered: the yes was not kept; said to the player, the path to the log only */
            this.log(`${FOLDERS_UNWRITABLE} (${this.file}: ${errorText(e)})`);
            return FOLDERS_UNWRITABLE;
        }
        return null;
    }
}
