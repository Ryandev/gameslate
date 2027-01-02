import fs from 'node:fs';
import path from 'node:path';
import { guard } from '@mabelguide/sdk';
import { z } from 'zod';
import { writePrivateFileOrThrow } from '../config/boundaries.js';

/*
 * What the player answered when a plugin first asked to read a program (docs/specs/settings.md,
 * SETTINGS-108, 118): Allow or Never, for a plugin, a game and the builds the answer covered. Kept
 * in `<configDir>/reading-consents.json`, beside `reading-blocks.json` and written only by the
 * daemon; read at each use, so a fix by hand takes effect at once. An absent file is nothing
 * answered (first run: ask about everything). One that can't be read or doesn't parse allows
 * nothing: no earlier Allow is honoured, and an answer given meanwhile holds in memory for this
 * session and never overwrites the damaged file. Never sent anywhere, and no name, path, process
 * id or plugin text goes in: only ids.
 */

const FILE = 'reading-consents.json';

/** The most entries it keeps (SETTINGS-118): far above any real list. */
export const MAX_CONSENTS = 500;
const MAX_ID = 200;
/* a build id as a manifest may spell one (GameBuildSchema) */
const BUILD_ID = /^[A-Za-z0-9._-]{1,128}$/;
const MAX_BUILDS = 200;

const EntrySchema = z
    .object({
        pluginId: z.string().min(1).max(MAX_ID),
        gameId: z.string().min(1).max(MAX_ID),
        /** the builds the answer covers: the one it was given for, or all the update dialog listed */
        builds: z.array(z.string().regex(BUILD_ID)).max(MAX_BUILDS),
        /** every build the plugin listed for the game when it was answered (SETTINGS-112) */
        listed: z.array(z.string().regex(BUILD_ID)).max(MAX_BUILDS),
        answer: z.enum(['allow', 'never']),
    })
    .strict();
const ConsentsSchema = z.object({ entries: z.array(EntrySchema).max(MAX_CONSENTS) }).strict();

export type ConsentEntry = z.infer<typeof EntrySchema>;
export type ConsentAnswer = ConsentEntry['answer'];

/** Why nothing is allowed while the file can't be used, in fixed words naming it: the path and the
 * parser's text go to the log. */
export const CONSENTS_UNREADABLE =
    "Can't read what you allowed Mabel to read: reading-consents.json can't be read";
export const CONSENTS_DAMAGED =
    "Can't read what you allowed Mabel to read: reading-consents.json is damaged";
export const CONSENTS_UNWRITABLE = "Can't save what you allowed Mabel to read";
export const CONSENTS_FULL = `at most ${MAX_CONSENTS} answers are kept: forget one in Settings first`;

type Read =
    { kind: 'ok'; entries: ConsentEntry[] } | { kind: 'problem'; reason: string; detail: string };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* The parser's words for the log, never the file's contents (SETTINGS-118): Node's own message
 * quotes the text around the fault, so only the error's name and its position are kept. */
export function parserWords(e: unknown): string {
    const name = e instanceof Error ? e.name : 'Error';
    const at = e instanceof Error ? /position (\d+)/.exec(e.message)?.[1] : undefined;
    return at === undefined ? name : `${name} at position ${at}`;
}

function load(file: string): Read {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        /* Recovered: no file is the first run, nothing answered */
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { kind: 'ok', entries: [] };
        return { kind: 'problem', reason: CONSENTS_UNREADABLE, detail: errorText(e) };
    }
    let detail: string;
    try {
        const parsed = ConsentsSchema.safeParse(JSON.parse(text));
        if (parsed.success) return { kind: 'ok', entries: parsed.data.entries };
        /* the schema's own words can quote what it was given: its code and where, only */
        const issue = parsed.error.issues[0];
        detail = issue ? `${issue.code} at ${issue.path.join('.') || 'the top'}` : 'invalid';
    } catch (e) {
        /* Reported: the file is damaged, which allows nothing and says why */
        detail = parserWords(e);
    }
    return { kind: 'problem', reason: CONSENTS_DAMAGED, detail };
}

/** The answers as read just now: the file's, or (while it can't be used) this session's own. */
export type ConsentsNow =
    | { kind: 'ok'; entries: readonly ConsentEntry[] }
    | { kind: 'problem'; reason: string; entries: readonly ConsentEntry[] };

const sameGame = (e: ConsentEntry, pluginId: string, gameId: string) =>
    e.pluginId === pluginId && e.gameId === gameId;

export class ReadingConsents {
    private readonly file: string;
    /* the last problem logged: it is read at every state, the log says it once */
    private logged: string | null = null;
    /* answers given while the file can't be used: this session only, never written */
    private session: ConsentEntry[] = [];

    constructor(
        private readonly configDir: string,
        private readonly log: (line: string) => void,
    ) {
        this.file = path.join(configDir, FILE);
    }

    /** One read of the file. */
    now(): ConsentsNow {
        const loaded = load(this.file);
        if (loaded.kind === 'ok') {
            this.logged = null;
            this.session = [];
            return { kind: 'ok', entries: loaded.entries };
        }
        const line = `${loaded.reason} (${this.file}: ${loaded.detail})`;
        if (line !== this.logged) this.log(line);
        this.logged = line;
        return { kind: 'problem', reason: loaded.reason, entries: this.session };
    }

    /**
     * Keeps `entry`, replacing what it overlaps: every answer of the plugin for the game when
     * `replaceGame` (the update dialog's answer, SETTINGS-112), else the answers covering one of
     * its builds. An update's Allow keeps the game's Nevers: it never turns one into an Allow
     * (SETTINGS-665). Returns the reason it wasn't kept, or null.
     */
    record(entry: ConsentEntry, replaceGame: boolean): string | null {
        const checked = EntrySchema.safeParse(entry);
        if (!checked.success) return 'that answer is not one Mabel can keep';
        const loaded = load(this.file);
        const kept = (list: readonly ConsentEntry[]) =>
            list.filter(e => {
                if (!sameGame(e, entry.pluginId, entry.gameId)) return true;
                if (replaceGame) return e.answer === 'never' && entry.answer === 'allow';
                return !e.builds.some(b => entry.builds.includes(b));
            });
        if (loaded.kind === 'problem') {
            this.now();
            this.session = [...kept(this.session), entry];
            return null;
        }
        const next = [...kept(loaded.entries), entry];
        if (next.length > MAX_CONSENTS) return CONSENTS_FULL;
        return this.write(next);
    }

    /** Forgets the plugin's answers for the game (always allowed, SETTINGS-118). */
    forget(pluginId: string, gameId: string): string | null {
        const loaded = load(this.file);
        const without = (list: readonly ConsentEntry[]) =>
            list.filter(e => !sameGame(e, pluginId, gameId));
        if (loaded.kind === 'problem') {
            this.session = without(this.session);
            return null;
        }
        return this.write(without(loaded.entries));
    }

    /**
     * Forgets every Allow the plugin holds, for every game (SETTINGS-125): the plugin is removed or
     * another is added under its id. Nevers stay, since keeping one can only refuse (SETTINGS-129).
     * Unlike `forget` it throws while the file can't be read or written, so the caller changes
     * nothing: a damaged file would bring the Allow back once fixed by hand.
     */
    forgetAllows(pluginId: string): 'forgot' | 'had-none' {
        const loaded = load(this.file);
        /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed union's own field; a guard() closure can't narrow it */
        if (loaded.kind === 'problem') throw new Error(loaded.reason);
        const kept = loaded.entries.filter(e => e.pluginId !== pluginId || e.answer !== 'allow');
        if (kept.length === loaded.entries.length) return 'had-none';
        const why = this.write(kept);
        guard(why === null, () => `${why}`);
        return 'forgot';
    }

    /** Throws while the file can't be read, or it or its folder can't be written, changing nothing:
     * what an install asks before its version goes in, so a later keep or forget has a file to work
     * on (SETTINGS-906). A look only: the write itself can still fail later. */
    checkWritable(): void {
        const loaded = load(this.file);
        /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed union's own field; a guard() closure can't narrow it */
        if (loaded.kind === 'problem') throw new Error(loaded.reason);
        /* a look, not a write: an install's own record of its steps has no stray file rename in it */
        try {
            for (const target of [this.configDir, this.file]) {
                if (fs.existsSync(target)) fs.accessSync(target, fs.constants.W_OK);
            }
        } catch (cause) {
            /* Reported: the install is refused with these words, the plugin stays as it was */
            this.log(`${CONSENTS_UNWRITABLE} (${this.file}: ${errorText(cause)})`);
            throw new Error(CONSENTS_UNWRITABLE, { cause });
        }
    }

    /**
     * Keeps the plugin's Allows only for these builds (SETTINGS-906): the build ids come out of each
     * Allow's `builds` and `listed` unless `kept` names them for that game, and an Allow left
     * covering none goes. Nevers stay. An empty `kept` forgets every Allow of the plugin. Throws
     * while the file can't be read or written, so the caller changes nothing.
     */
    keepBuildAllows(
        pluginId: string,
        kept: ReadonlyArray<{ gameId: string; buildId: string }>,
    ): 'forgot' | 'had-none' {
        const loaded = load(this.file);
        /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed union's own field; a guard() closure can't narrow it */
        if (loaded.kind === 'problem') throw new Error(loaded.reason);
        const isKept = (e: ConsentEntry, id: string) =>
            kept.some(k => k.gameId === e.gameId && k.buildId === id);
        let changed = false;
        const entries = loaded.entries.flatMap(e => {
            if (e.pluginId !== pluginId || e.answer !== 'allow') return [e];
            const builds = e.builds.filter(id => isKept(e, id));
            const listed = e.listed.filter(id => isKept(e, id));
            if (builds.length === e.builds.length && listed.length === e.listed.length) return [e];
            changed = true;
            return builds.length === 0 ? [] : [{ ...e, builds, listed }];
        });
        if (!changed) return 'had-none';
        const why = this.write(entries);
        guard(why === null, () => `${why}`);
        return 'forgot';
    }

    /**
     * Forgets what the player answered for a game, whichever plugin it was given to: every Allow and
     * Never (`'all'`), or only the Nevers (`'nevers'`, so a Never never turns into an Allow,
     * SETTINGS-259, 272). Throws while the file can't be read or written, so the caller changes
     * nothing; nothing to forget is not an error (SETTINGS-274).
     */
    forgetGame(gameId: string, which: 'all' | 'nevers'): 'forgot' | 'had-none' {
        const loaded = load(this.file);
        /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed union's own field; a guard() closure can't narrow it */
        if (loaded.kind === 'problem') throw new Error(loaded.reason);
        const kept = loaded.entries.filter(
            e => e.gameId !== gameId || (which === 'nevers' && e.answer === 'allow'),
        );
        if (kept.length === loaded.entries.length) return 'had-none';
        const why = this.write(kept);
        guard(why === null, () => `${why}`);
        return 'forgot';
    }

    private write(entries: readonly ConsentEntry[]): string | null {
        try {
            /* a file another reader sees whole or not changed: never a half-written one, which
             * would read as damaged and allow nothing */
            const text = `${JSON.stringify({ entries }, null, 2)}\n`;
            writePrivateFileOrThrow(this.configDir, `${this.file}.tmp`, text);
            fs.renameSync(`${this.file}.tmp`, this.file);
        } catch (e) {
            /* Reported: an answer that wasn't kept is said, never shown as kept */
            this.log(`${CONSENTS_UNWRITABLE} (${this.file}: ${errorText(e)})`);
            return CONSENTS_UNWRITABLE;
        }
        return null;
    }
}
