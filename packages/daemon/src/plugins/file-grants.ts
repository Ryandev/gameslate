import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
    FileGrantSchema,
    PluginIdSchema,
    fileGrantKey,
    fileLines,
    guard,
    pluginFileGrants,
    type FileGrant,
    type PluginFiles,
    type PluginManifest,
    unacceptedGrants,
} from '@mabelguide/sdk';

/*
 * The files the player let each plugin read (FILES-07, docs/specs/plugin-files.md):
 * `<configDir>/plugin-files.json`, the only record of them. Installing, an update's yes, the cog's
 * Review and turning map building on all write it; a map build reads it (FILES-09). None yet is
 * none accepted; a file that can't be read stops every build, never read as all or none.
 */

const FILE = 'plugin-files.json';

const GrantsFileSchema = z.object({
    accepted: z.record(PluginIdSchema, z.array(FileGrantSchema)),
});
type GrantsFile = z.infer<typeof GrantsFileSchema>;

/** Why the record can't be used, in fixed words: the path and the parser's text go to the log. */
export const GRANTS_UNREADABLE = "Can't read the files you allowed plugins to read: can't be read";
export const GRANTS_DAMAGED = "Can't read the files you allowed plugins to read: damaged";
export const GRANTS_UNWRITABLE = "Can't save the files you allowed plugins to read";

/** A refusal to start a build, or to accept, said to the player. */
export const REVIEW_FIRST = 'Review the files this plugin reads first';
/** The same question for a game whose permissions were removed: it names the game (SETTINGS-292). */
const AGAIN_START = 'Review the files this plugin reads for ';
const AGAIN_END = ' again';
export const reviewAgain = (title: string) => `${AGAIN_START}${title}${AGAIN_END}`;
/** Whether `reason` is the files question, for the plugin or for one game of it. */
export const isReviewQuestion = (reason: string) =>
    reason === REVIEW_FIRST || (reason.startsWith(AGAIN_START) && reason.endsWith(AGAIN_END));
export const PLUGIN_CHANGED =
    'This plugin changed, or this page is older than Mabel: reload the page and look at its files again';

/* own keys only: an id such as `constructor` is any other id, not the record's prototype */
const acceptedOf = (file: GrantsFile, id: string): FileGrant[] =>
    Object.hasOwn(file.accepted, id) ? (file.accepted[id] ?? []) : [];

export type Unaccepted = { kind: 'ok'; grants: FileGrant[] } | { kind: 'problem'; reason: string };

type Loaded = { kind: 'ok'; file: GrantsFile } | { kind: 'problem'; reason: string };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* the record, or why it can't be used with the detail for the log (the path, the parser's
 * text), which the screens never show */
type Read = { kind: 'ok'; file: GrantsFile } | { kind: 'problem'; reason: string; detail: string };

function load(file: string): Read {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        /* Recovered: a missing grants file is a first run with nothing accepted; any other read
         * failure is returned as a problem */
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return { kind: 'ok', file: { accepted: {} } };
        return { kind: 'problem', reason: GRANTS_UNREADABLE, detail: errorText(e) };
    }
    let detail: string;
    try {
        const parsed = GrantsFileSchema.safeParse(JSON.parse(text));
        if (parsed.success) return { kind: 'ok', file: parsed.data };
        detail = parsed.error.issues[0]?.message ?? 'invalid';
    } catch (e) {
        /* Recovered: unparseable grants are returned as a 'damaged' problem with the detail, not
         * read as empty */
        detail = errorText(e);
    }
    return { kind: 'problem', reason: GRANTS_DAMAGED, detail };
}

export class FileGrants {
    private readonly file: string;
    /* the last problem logged: the list is read every few seconds, the log says it once */
    private logged: string | null = null;
    /* the record as `onOneRead` read it, while its work runs */
    private held: Loaded | null = null;

    constructor(
        private readonly configDir: string,
        private readonly log: (line: string) => void,
        /** what is forgotten with the grants: the folders agreed to for a plugin (GAMEDIR-15) */
        private readonly alsoForget?: (id: string) => void,
    ) {
        this.file = path.join(configDir, FILE);
    }

    /** `work` with one read of the record for everything it asks (the list asks for every plugin).
     * Only for work that reads, and in one go. */
    onOneRead<T>(work: () => T): T {
        this.held = this.read();
        try {
            return work();
        } finally {
            this.held = null;
        }
    }

    /* read at each use: the record is small, and a fix by hand takes effect at once */
    private read(): Loaded {
        if (this.held) return this.held;
        const loaded = load(this.file);
        if (loaded.kind === 'ok') {
            this.logged = null;
            return loaded;
        }
        const line = `${loaded.reason} (${this.file}: ${loaded.detail})`;
        if (line !== this.logged) this.log(line);
        this.logged = line;
        return { kind: 'problem', reason: loaded.reason };
    }

    /** Why no build may start at all, or null (FILES-07). */
    problem(): string | null {
        const loaded = this.read();
        return loaded.kind === 'problem' ? loaded.reason : null;
    }

    /** The manifest's grants not accepted yet, from one read of the record, or why it can't be
     * read. */
    findUnaccepted(manifest: PluginManifest): Unaccepted {
        const loaded = this.read();
        if (loaded.kind === 'problem') return loaded;
        const grants = unacceptedGrants(
            pluginFileGrants(manifest),
            acceptedOf(loaded.file, manifest.id),
        );
        return { kind: 'ok', grants };
    }

    /** The manifest's grants not accepted yet; throws while the record can't be read. */
    getUnaccepted(manifest: PluginManifest): FileGrant[] {
        const found = this.findUnaccepted(manifest);
        /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed union's own field; a guard() closure can't narrow it */
        if (found.kind === 'problem') throw new Error(found.reason);
        return found.grants;
    }

    /** What an update asks for in files (FILES-10): the grants of `next` not accepted yet that the
     * installed copy's manifest didn't pair, word for word. Nothing is accepted by it. When the
     * installed manifest isn't known, every grant not accepted yet, as before. Throws while the
     * record can't be read. The one answer the installer, the list and Settings all use. */
    getAsked(next: PluginManifest, installed: PluginManifest | undefined): FileGrant[] {
        const unaccepted = this.getUnaccepted(next);
        if (!installed) return unaccepted;
        return unacceptedGrants(unaccepted, pluginFileGrants(installed));
    }

    /** What the cog shows of a plugin's files (FILES-06, 11); while the record can't be read,
     * not accepted and why, so a screen says so rather than asking again (FILES-07). */
    view(manifest: PluginManifest): PluginFiles {
        const grants = pluginFileGrants(manifest);
        const found = this.findUnaccepted(manifest);
        return {
            lines: fileLines(grants),
            grants,
            accepted: found.kind === 'ok' && found.grants.length === 0,
            problem: found.kind === 'problem' ? found.reason : null,
        };
    }

    /** Records `shown` for the plugin, when its manifest still pairs every one of them; a reason
     * when it doesn't (FILES-08) or the record can't be read. */
    accept(manifest: PluginManifest, shown: readonly FileGrant[]): string | null {
        const loaded = this.read();
        if (loaded.kind === 'problem') return loaded.reason;
        const current = new Set(pluginFileGrants(manifest).map(fileGrantKey));
        if (shown.some(g => !current.has(fileGrantKey(g)))) return PLUGIN_CHANGED;
        const had = acceptedOf(loaded.file, manifest.id);
        const merged = [...had, ...unacceptedGrants(shown, had)];
        return this.save({ accepted: { ...loaded.file.accepted, [manifest.id]: merged } });
    }

    /** Records every grant of a manifest the player has just said yes to as a whole (an install
     * or an update whose zip they confirmed). Throws while the record can't be read. */
    acceptAll(manifest: PluginManifest): void {
        const problem = this.accept(manifest, pluginFileGrants(manifest));
        guard(!problem, () => `${problem}`);
    }

    /** Forgets every grant recorded for a plugin id, and the folders agreed to for it: its plugin is
     * removed, or another is added by URL under its id (FILES-22, GAMEDIR-15).
     * Throws while the record can't be read or written, so its caller changes nothing. */
    forget(id: string): void {
        this.alsoForget?.(id);
        const loaded = this.read();
        /* eslint-disable-next-line mabel/no-manual-guard -- the message is the narrowed union's own field; a guard() closure can't narrow it */
        if (loaded.kind === 'problem') throw new Error(loaded.reason);
        if (!Object.hasOwn(loaded.file.accepted, id)) return;
        const { [id]: _forgotten, ...rest } = loaded.file.accepted;
        const problem = this.save({ accepted: rest });
        guard(!problem, () => `${problem}`);
    }

    /* the record written, or why it wasn't, the path to the log only (FILES-07) */
    private save(file: GrantsFile): string | null {
        try {
            this.write(file);
        } catch (e) {
            /* Recovered: a failed write is logged and its message returned, so the caller tells
             * the player the grant was not kept */
            this.log(`${GRANTS_UNWRITABLE} (${this.file}: ${errorText(e)})`);
            return GRANTS_UNWRITABLE;
        }
        return null;
    }

    /* a failed write throws: the player's yes would be lost, so accept() says so */
    private write(file: GrantsFile): void {
        fs.mkdirSync(this.configDir, { recursive: true, mode: 0o700 });
        const tmp = `${this.file}.tmp`;
        fs.writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
        fs.renameSync(tmp, this.file);
    }
}
