import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { declaredFiles, guard, type PluginManifest } from '@gameslate/sdk';
import {
    candidateFolders,
    runCandidate,
    judgeRunningFolder,
    type Candidate,
    type ProgramView,
} from './running-folder.js';
import { coversPatterns, filesWith, idOf, recordedFiles, without } from './record-files.js';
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
const FilesByFolder = z.record(
    z.string().max(201),
    z.record(z.string().max(4096), z.array(z.string().max(512)).max(512)),
);
/* keyed by the plugin and the game, so an agreement is never another plugin's (GAMEDIR-15) */
const RecordSchema = z.object({
    agreed: z.record(z.string().max(201), Paths),
    /* the files each agreed folder was agreed for, as the offer listed them (GAMEDIR-45): a folder
     * with none here reads nothing. Absent in a record an older build saved. */
    files: FilesByFolder.default({}),
    declined: z.record(z.string().max(201), z.array(z.string().max(4096)).max(50)),
    /* the files each no was answered for (GAMEDIR-52): a folder with none here is not asked again */
    declinedFiles: FilesByFolder.default({}),
});
export type RecordFile = z.infer<typeof RecordSchema>;

export const FOLDERS_UNREADABLE =
    "Can't read the folders you agreed to build maps from: can't be read";
export const FOLDERS_DAMAGED = "Can't read the folders you agreed to build maps from: damaged";
export const FOLDERS_UNWRITABLE = "Can't save the folder you agreed to build maps from";
export const NOT_THE_OFFER = 'that folder is no longer the one offered';
/* said when what would be written fails the record's own schema, so it is never saved damaged */
export const NOT_REMEMBERED_LONG_ID =
    "a folder can't be remembered for a plugin or game with a name this long";

type Read = { kind: 'ok'; file: RecordFile } | { kind: 'problem'; reason: string; detail: string };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function load(file: string): Read {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        /* Recovered: no record is a first run with nothing agreed; any other failure is a problem */
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { kind: 'ok', file: { agreed: {}, declined: {}, files: {}, declinedFiles: {} } };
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

/** The name a folder is known by outside the PC: a hash salted with a secret of the running
 * daemon, so no path reaches a screen and a guessed path can't be confirmed against it
 * (GAMEDIR-30). */
export const folderAlias = (dir: string, salt: string): string =>
    `@${crypto.createHash('sha256').update(`${salt}\0${dir}`).digest('hex').slice(0, 16)}`;

/* the name an agreed folder had before names were salted: read from old blocks, never made */
const unsaltedAlias = (dir: string): string =>
    `@${crypto.createHash('sha256').update(dir).digest('hex').slice(0, 16)}`;

const keyOf = (pluginId: string, gameId: string): string => `${pluginId}/${gameId}`;

const own = (record: Record<string, string[]>, key: string): string[] =>
    Object.hasOwn(record, key) ? (record[key] ?? []) : [];

/** What a screen and the journal say of a refused folder its data variable named: fixed words,
 * since the value is the process's own text and the plugin chose the variable (GAMEDIR-19). */
export const DATA_FOLDER_WORDS = 'the folder its data variable names';
export const CHANGED_WORDS = 'the folder changed since the game was checked';
export const MOVE_WORDS = "Move the game's folder to ~/Games and start it again.";
export const DATA_REFUSED_WORDS = "it isn't a folder GameSlate may offer";

/** A folder the PC found a game running from, as GET /api/plugins shows it (GAMEDIR-07). */
export interface FoundFolder {
    /** what an answer names: bound to the real folder, so it changes with the folder found */
    id: string;
    /** how a screen names it: `~/…` inside the home folder, else its last part */
    folder: string;
}

/** What a found folder is worth asking about, by what it holds: asked about, passed over (it holds
 * none of the files, or the manifest offers it already), or refused with why (GAMEDIR-06). */
export type Check = 'ask' | 'skip' | { refused: string };

/** What the PC makes of the folders it found a game running from now (GAMEDIR-04..07). */
export type Refusal = { folder: string; reason: string; advice?: boolean };
export type Offer =
    | { kind: 'offer'; found: FoundFolder; dir: string; refused: Refusal[] }
    | { kind: 'none'; refused: Refusal[] };

type Game = PluginManifest['games'][number];

/** A plugin's game: what an agreement is for (GAMEDIR-15). */
export interface Scope {
    pluginId: string;
    game: Game;
}

/* what the process held, in memory: every candidate in the order GAMEDIR-01 gives, and a seed
 * the offer's id is made from, new for each run */
interface Found {
    seed: string;
    candidates: Candidate[];
}

/** What another thread needs to answer for the same folders (`RunningFolders.seed`). */
export interface RunningFoldersSeed {
    configDir: string;
    salt: string;
    found: Array<[string, Found]>;
    /** the record as it was read for the seed: a folder agreed to and forgotten while the other
     * thread looks must not be in what it finds */
    record: Read;
}

/* the candidate and the folder judged are one place, as the rule spells it (a link swapped in since
 * the check leads elsewhere) */
const sameFolder = (judged: string, candidate: string, pc: PcGameFolders): boolean =>
    pc.host.ruleForm(judged) === pc.host.ruleForm(candidate);

/** Every file pattern the game's locations declare, each once: what an offer lists (GAMEDIR-45). */
export const declaredPatterns = (game: Game): string[] => [
    ...new Set(game.inputs.flatMap(input => declaredFiles(input))),
];

export class RunningFolders {
    private readonly file: string;
    private logged: string | null = null;
    private readonly loggedRefusals = new Set<string>();
    private readonly found = new Map<string, Found>();
    /* the record as `onOneRead` read it, while its work runs */
    private held: Read | null = null;
    /* the record another thread's copy was given: it never reads the file */
    private given: Read | null = null;
    /* counts each time what was found for a game is set or dropped (stamp()) */
    private foundChanges = 0;
    /* the notes last logged for each game: asked again at every refresh, said when they change */
    private readonly noted = new Map<string, string>();

    constructor(
        private readonly configDir: string,
        private readonly log: (line: string) => void,
        /** the process's own file and environment, from the OS layer */
        private readonly view: (pid: number) => ProgramView,
        /* new for each run of the daemon: an alias is for the page open now, never a name to keep */
        private readonly salt: string = crypto.randomUUID(),
    ) {
        this.file = path.join(configDir, FILE);
    }

    /** GameSlate's own config folder, which no folder offered may be or hold (GAMEDIR-04) */
    get ownFolder(): string {
        return this.configDir;
    }

    private read(): Read {
        const known = this.held ?? this.given;
        if (known) return known;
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

    /** `work` with one read of the record for everything it asks: a list asks for every game and
     * folder (365 reads an answer, 2026-12-29). Only for work that reads, and in one go. */
    onOneRead<T>(work: () => T): T {
        this.held = this.read();
        try {
            return work();
        } finally {
            this.held = null;
        }
    }

    /** What the PC found games running from and the record of now, for a thread that looks at their
     * folders (plugins/listing-thread.ts): names and offers come out the same. */
    seed(): RunningFoldersSeed {
        return {
            configDir: this.configDir,
            salt: this.salt,
            found: [...this.found],
            record: this.read(),
        };
    }

    /** The record `seed` came from as it was then, naming folders alike. */
    static from(seed: RunningFoldersSeed, log: (line: string) => void): RunningFolders {
        const nothingRuns = () => {
            throw new Error('this record looks at no program');
        };
        const running = new RunningFolders(seed.configDir, log, nothingRuns, seed.salt);
        running.given = seed.record;
        for (const [gameId, found] of seed.found) running.found.set(gameId, found);
        return running;
    }

    /** The record as it is now with how often what was found changed: the same text, the same
     * folders offered (SETTINGS-643). Read from the file, so a change made by any means shows. */
    stamp(): string {
        const r = this.read();
        const held = r.kind === 'ok' ? JSON.stringify(r.file) : r.reason;
        return `${this.foundChanges}|${held}`;
    }

    /** Why nothing is offered from the record, or null (GAMEDIR-11). */
    problem(): string | null {
        const r = this.read();
        return r.kind === 'problem' ? r.reason : null;
    }

    /** The files a folder was agreed for, for a plugin's game: those the offer listed (GAMEDIR-45);
     * none for a folder agreed before they were kept, or while the record can't be read. */
    agreedFiles(pluginId: string, gameId: string, dir: string): string[] {
        const r = this.read();
        if (r.kind !== 'ok') return [];
        return recordedFiles(r.file.files, keyOf(pluginId, gameId), dir) ?? [];
    }

    /** The real folders the player agreed to for a plugin's game; none while the record can't be
     * read. */
    agreed(pluginId: string, gameId: string): string[] {
        const r = this.read();
        return r.kind === 'ok' ? own(r.file.agreed, keyOf(pluginId, gameId)) : [];
    }

    /** The real folders the player said no to for a plugin's game; none while the record can't be
     * read. */
    declined(pluginId: string, gameId: string): string[] {
        const r = this.read();
        return r.kind === 'ok' ? own(r.file.declined, keyOf(pluginId, gameId)) : [];
    }

    aliasOf = (dir: string): string => folderAlias(dir, this.salt);

    /** The real folder an alias names among everything agreed, or null. */
    resolve(alias: string): string | null {
        const r = this.read();
        if (r.kind !== 'ok') return null;
        const all = Object.values(r.file.agreed).flat();
        return all.find(d => this.aliasOf(d) === alias) ?? null;
    }

    /** The real folder a name saved in a block names: this start's alias, or the unsalted one an
     * older build saved (GAMEDIR-44). Only for reading what was saved; an answer to a device never
     * takes the old name (GAMEDIR-30). */
    resolveSaved(name: string): string | null {
        const r = this.read();
        if (r.kind !== 'ok') return null;
        const all = Object.values(r.file.agreed).flat();
        return (
            all.find(d => this.aliasOf(d) === name) ??
            all.find(d => unsaltedAlias(d) === name) ??
            null
        );
    }

    /** The real folders a plugin's games have been agreed to, for the file review (GAMEDIR-15). */
    agreedBy(pluginId: string): string[] {
        const r = this.read();
        if (r.kind !== 'ok') return [];
        return Object.entries(r.file.agreed).flatMap(([key, dirs]) =>
            key.startsWith(`${pluginId}/`) ? dirs : [],
        );
    }

    /** Forgets every folder agreed or declined for a plugin: it is removed, or another is added
     * under its id (GAMEDIR-15, with FILES-22). Throws while the record can't be read or
     * written, so its caller changes nothing. */
    forgetPlugin(pluginId: string): void {
        const r = this.read();
        /* eslint-disable-next-line gameslate/no-manual-guard -- the message is the narrowed union's own field; a guard() closure can't narrow it */
        if (r.kind === 'problem') throw new Error(r.reason);
        this.forget(r.file, key => key.startsWith(`${pluginId}/`));
    }

    /* saves the record without the games `mine` picks, when it holds any */
    private forget(file: RecordFile, mine: (key: string) => boolean): void {
        const had = [...Object.keys(file.agreed), ...Object.keys(file.declined)].some(mine);
        if (!had) return;
        const problem = this.save(without(file, mine));
        guard(!problem, () => `${problem}`);
    }

    /** Forgets every folder agreed or declined for a game, whichever plugin it was for (Remove
     * permissions, SETTINGS-272). Throws while the record can't be read or written, so its caller
     * changes nothing; nothing to forget is not an error. A key is `plugin/game`, split at the
     * first slash (a plugin's id holds none). */
    forgetGame(gameId: string): void {
        const r = this.read();
        /* eslint-disable-next-line gameslate/no-manual-guard -- the message is the narrowed union's own field; a guard() closure can't narrow it */
        if (r.kind === 'problem') throw new Error(r.reason);
        this.forget(r.file, key => key.slice(key.indexOf('/') + 1) === gameId);
    }

    /** A game's process was matched: looks where it runs from (GAMEDIR-01, 02) and keeps what it
     * finds in memory, in place of what an earlier run found. Nothing is listed or read here. */
    seen(game: Game, pid: number): void {
        const { candidates, notes } = candidateFolders(this.view(pid), game.dataFolderEnv);
        if (this.noted.get(game.id) !== notes.join('\n')) {
            this.noted.set(game.id, notes.join('\n'));
            for (const note of notes) this.log(`[folders] ${game.id}: ${note}`);
        }
        this.keep(game.id, candidates);
    }

    /* what a look found stays while it finds the same, and goes when it finds nothing (GAMEDIR-18) */
    private keep(gameId: string, candidates: Candidate[]): void {
        const key = (list: Candidate[]) => list.map(c => `${c.source}:${c.folder}`).join('\0');
        const old = this.found.get(gameId);
        if (candidates.length === 0) {
            if (this.found.delete(gameId)) this.foundChanges += 1;
        } else if (old === undefined || key(old.candidates) !== key(candidates)) {
            this.found.set(gameId, { seed: crypto.randomUUID(), candidates });
            this.foundChanges += 1;
        }
    }

    /** A PC game on Windows was allowed to be read (GAMEDIR-40): the folder of the file the daemon
     * checked is kept in memory in place of an earlier run's. Nothing is listed or read here. */
    seenRun(game: Game, exePath: string): void {
        const { candidates, notes } = runCandidate(exePath);
        for (const note of notes) this.log(`[folders] ${game.id}: ${note}`);
        this.keep(game.id, candidates);
    }

    /** The game stopped: what its run found is no longer offered (GAMEDIR-02). */
    gone(gameId: string): void {
        if (this.found.delete(gameId)) this.foundChanges += 1;
    }

    /** The first folder the PC found for the game that is still one to offer: judged again now,
     * not already agreed or declined, and one `check` asks about (GAMEDIR-04..06). The others are left; those the rule refused are returned with why. */
    offer(scope: Scope, pc: PcGameFolders, check: (dir: string) => Check): Offer {
        const { pluginId, game } = scope;
        const found = this.found.get(game.id);
        const r = this.read();
        const none: Offer = { kind: 'none', refused: [] };
        if (!found || r.kind !== 'ok' || pc.buildFoldersProblem !== null) return none;
        const key = keyOf(pluginId, game.id);
        /* a folder agreed to is known while its files cover what the game declares now, and one said
         * no to likewise (GAMEDIR-46, 52); a no an older build recorded, with no files, always is */
        const declared = declaredPatterns(game);
        const covered = own(r.file.agreed, key).filter(dir =>
            coversPatterns(declared, recordedFiles(r.file.files, key, dir) ?? []),
        );
        const refusedBefore = own(r.file.declined, key).filter(dir => {
            const said = recordedFiles(r.file.declinedFiles, key, dir);
            return said === undefined || coversPatterns(declared, said);
        });
        const known = [...covered, ...refusedBefore];
        const refused: Refusal[] = [];
        /* a refusal names the folder and says why, but never for the data variable's value: a plugin
         * picks that variable, so its value may be anything the process holds (GAMEDIR-19) */
        const refuse = (
            candidate: Candidate,
            named: string,
            reason: string,
            place = false,
        ): void => {
            const fixed = candidate.source === 'data-env';
            /* a game checked on Windows is told what to do, in a sentence of its own, when the place
             * itself is refused; a link or a folder that couldn't be checked is not cured by moving */
            const advice = candidate.source === 'run' && place ? `. ${MOVE_WORDS}` : '';
            const said = fixed
                ? { folder: DATA_FOLDER_WORDS, reason: DATA_REFUSED_WORDS }
                : {
                      folder: named,
                      reason: `${reason}${advice}`,
                      ...(advice ? { advice: true } : {}),
                  };
            refused.push(said);
            this.noteRefusal(game.id, fixed ? said.folder : candidate.folder, said.reason);
        };
        for (const candidate of found.candidates) {
            const judged = judgeRunningFolder(candidate.folder, pc);
            if (judged.kind !== 'ok') {
                refuse(
                    candidate,
                    shown(candidate.folder, pc.homePath),
                    judged.reason,
                    judged.place === true,
                );
                continue;
            }
            if (candidate.source === 'run' && !sameFolder(judged.dir, candidate.folder, pc)) {
                /* the folder was swapped for a link since the file was checked (GAMEDIR-40) */
                refuse(candidate, shown(candidate.folder, pc.homePath), CHANGED_WORDS);
                continue;
            }
            const worth = known.includes(judged.dir) ? 'skip' : check(judged.dir);
            if (worth === 'ask') {
                const id = idOf(found.seed, judged.dir, declaredPatterns(game));
                return {
                    kind: 'offer',
                    found: { id, folder: shown(judged.dir, pc.homePath) },
                    dir: judged.dir,
                    refused,
                };
            }
            if (worth !== 'skip') refuse(candidate, shown(judged.dir, pc.homePath), worth.refused);
        }
        return { kind: 'none', refused };
    }

    /* a refused candidate is said in the journal, in full, once for each reason */
    private noteRefusal(gameId: string, candidate: string, reason: string): void {
        const line = `[folders] ${gameId}: not offered ${candidate}: ${reason}`;
        if (this.loggedRefusals.has(line)) return;
        this.loggedRefusals.add(line);
        this.log(line);
    }

    /** The player's answer to the offer `id` (GAMEDIR-08): a reason when it isn't recorded. The
     * id names the real folder, so a link moved since it was shown no longer matches. */
    answer(
        scope: Scope,
        reply: { id: string; use: boolean },
        pc: PcGameFolders,
        check: (dir: string) => Check,
    ): string | null {
        const { pluginId, game } = scope;
        const { id, use } = reply;
        const offered = this.offer(scope, pc, check);
        if (offered.kind !== 'offer' || offered.found.id !== id) return NOT_THE_OFFER;
        const r = this.read();
        if (r.kind !== 'ok') return r.reason;
        const key = use ? 'agreed' : 'declined';
        const at = keyOf(pluginId, game.id);
        const had = own(r.file[key], at);
        const kept = [...had.filter(f => f !== offered.dir), offered.dir].slice(
            -(use ? MAX_AGREED_PER_GAME : 50),
        );
        if (!Object.hasOwn(r.file[key], at) && Object.keys(r.file[key]).length >= MAX_GAMES)
            return 'too many games have a remembered folder';
        /* an answer records the files the offer listed, which its id holds (GAMEDIR-45, 48, 52); a
         * folder a fifth yes pushed out goes */
        const patterns = declaredPatterns(game);
        const table = use ? 'files' : 'declinedFiles';
        const withFile = filesWith(r.file[table], at, { kept, dir: offered.dir, patterns });
        return this.save({
            ...r.file,
            [table]: withFile,
            [key]: { ...r.file[key], [at]: kept },
        });
    }

    private save(file: RecordFile): string | null {
        /* a record the next read would call damaged is never written (GAMEDIR-11) */
        if (!RecordSchema.safeParse(file).success) return NOT_REMEMBERED_LONG_ID;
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
