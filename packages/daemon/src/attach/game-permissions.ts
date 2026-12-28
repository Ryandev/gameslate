import fs from 'node:fs';
import path from 'node:path';
import { PluginIdSchema } from '@gameslate/sdk';
import { z } from 'zod';
import { writePrivateFileOrThrow } from '../config/boundaries.js';
import { PluginFeatureSchema, type PluginFeature } from '../plugins/settings.js';
import {
    contentFromLegacy,
    foreignKeyCount,
    isPluginId,
    readLegacy,
    type LegacyState,
} from './permission-migration.js';
import { parserWords } from './reading-consents.js';

/*
 * The per-game permission store (docs/specs/settings.md, SETTINGS-264 to 271), kept in
 * `<configDir>/permissions.json`: for each game whether GameSlate may read it (the main switch),
 * follow it live, and whether its files must be agreed again; and the plugin-wide switches the old
 * `plugins.json` had off for a plugin that isn't loaded yet. Only the daemon writes it, only through
 * the write function. Read at each use. Until the file exists the old files are migrated in memory
 * (they are never changed or deleted); absent with no old file is the first run. A file that can't
 * be read or doesn't parse is a problem: nothing is read and no switch can change.
 */

const FILE = 'permissions.json';

/** The most games it keeps: a record is made only for a game that deviates from the defaults. */
export const MAX_GAMES = 500;
const MAX_GAME_ID = 200;

const RecordSchema = z
    .object({ read: z.boolean(), live: z.boolean(), filesAgain: z.boolean() })
    .strict();
export type GameRecord = z.infer<typeof RecordSchema>;

/** What a game with no record has: readable, followed live, files agreed. */
export const DEFAULT_RECORD: GameRecord = { read: true, live: true, filesAgain: false };

/* What the old files held at our last write (SETTINGS-295): a change an older GameSlate makes to
 * them since is the difference, read once at the next start. */
const SeenSchema = z
    .object({
        games: z.array(z.string().max(MAX_GAME_ID)).max(MAX_GAMES),
        off: z.record(z.string(), z.array(PluginFeatureSchema).max(2)),
    })
    .strict();
export type LegacySeen = z.infer<typeof SeenSchema>;

const FileSchema = z
    .object({
        version: z.literal(1),
        games: z
            .record(z.string().min(1).max(MAX_GAME_ID), RecordSchema)
            .refine(r => Object.keys(r).length <= MAX_GAMES),
        held: z.record(PluginIdSchema, z.array(PluginFeatureSchema).max(2)),
        /* games whose maps the player switched off by switching off their last folder (SETTINGS-670) */
        noMaps: z.array(z.string().min(1).max(MAX_GAME_ID)).max(MAX_GAMES).default([]),
        legacy: SeenSchema.optional(),
    })
    .strict();

/** The store as the code holds it: records that deviate from the defaults, and the held switches. */
export interface PermissionContent {
    games: ReadonlyMap<string, GameRecord>;
    held: ReadonlyMap<string, ReadonlySet<PluginFeature>>;
    /** games with "build no maps" kept for them: a folder offered later starts off (SETTINGS-670) */
    noMaps?: ReadonlySet<string>;
}

export const PERMISSIONS_UNREADABLE =
    "Can't read what you allowed GameSlate to do with each game: permissions.json can't be read";
export const PERMISSIONS_DAMAGED =
    "Can't read what you allowed GameSlate to do with each game: permissions.json is damaged";
export const PERMISSIONS_UNWRITABLE = "Can't save what you allowed GameSlate to do with each game";
export const PERMISSIONS_FULL = `at most ${MAX_GAMES} games are kept: remove the permissions of one in Settings first`;

export type PermissionsNow =
    /** `stored` false: no file yet, the content is the old files' (the migration) */
    | { kind: 'ok'; content: PermissionContent; stored: boolean }
    | { kind: 'problem'; reason: string };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const recordOf = (content: PermissionContent, gameId: string): GameRecord =>
    content.games.get(gameId) ?? DEFAULT_RECORD;

const isDefault = (r: GameRecord) =>
    r.read === DEFAULT_RECORD.read &&
    r.live === DEFAULT_RECORD.live &&
    r.filesAgain === DEFAULT_RECORD.filesAgain;

/** The file's text for `content`: sorted, default records and empty holds left out. */
function textOf(content: PermissionContent, seen: LegacySeen | undefined): string {
    const games = [...content.games].filter(([, r]) => !isDefault(r)).sort(byKey);
    const held = [...content.held]
        .filter(([, features]) => features.size > 0)
        .map(([id, features]) => [id, [...features].sort()] as const)
        .sort(byKey);
    const file = {
        version: 1,
        games: Object.fromEntries(games),
        held: Object.fromEntries(held),
        ...(content.noMaps === undefined || content.noMaps.size === 0
            ? {}
            : { noMaps: [...content.noMaps].sort() }),
        ...(seen === undefined ? {} : { legacy: seen }),
    };
    return `${JSON.stringify(file, null, 2)}\n`;
}

/** What the old files hold, as the store keeps it: sorted, so the same state is the same text. */
export function seenOf(legacy: LegacyState): LegacySeen {
    const off = Object.entries(legacy.off)
        .filter(([, features]) => features.length > 0)
        .map(([id, features]) => [id, [...features].sort()] as const)
        .sort(byKey);
    return { games: [...legacy.blockedGames].sort(), off: Object.fromEntries(off) };
}

const byKey = (a: readonly [string, unknown], b: readonly [string, unknown]) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;

type Read =
    | { kind: 'absent' }
    | { kind: 'ok'; content: PermissionContent; seen: LegacySeen | undefined }
    | { kind: 'problem'; reason: string; detail: string };

function load(file: string): Read {
    let text: string;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (e) {
        /* Recovered: no file is the first run (or one not yet saved): the old files are migrated */
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') return { kind: 'absent' };
        return { kind: 'problem', reason: PERMISSIONS_UNREADABLE, detail: errorText(e) };
    }
    let detail: string;
    try {
        const parsed = FileSchema.safeParse(JSON.parse(text));
        if (parsed.success) {
            return {
                kind: 'ok',
                content: {
                    games: new Map(Object.entries(parsed.data.games)),
                    held: new Map(
                        Object.entries(parsed.data.held).map(([id, f]) => [id, new Set(f)]),
                    ),
                    noMaps: new Set(parsed.data.noMaps),
                },
                seen: parsed.data.legacy,
            };
        }
        /* the schema's own words can quote what it was given: its code and where, only */
        const issue = parsed.error.issues[0];
        detail = issue ? `${issue.code} at ${issue.path.join('.') || 'the top'}` : 'invalid';
    } catch (e) {
        /* Reported: the file is damaged, which blocks every game and says why */
        detail = parserWords(e);
    }
    return { kind: 'problem', reason: PERMISSIONS_DAMAGED, detail };
}

export class GamePermissions {
    private readonly file: string;
    /* the last problem logged: it is read at every poll, the log says it once */
    private logged: string | null = null;
    private loggedForeign: string | null = null;

    constructor(
        private readonly configDir: string,
        private readonly log: (line: string) => void,
    ) {
        this.file = path.join(configDir, FILE);
    }

    /** One read of the store, or of the old files while it has not been written. */
    now(): PermissionsNow {
        const loaded = load(this.file);
        if (loaded.kind === 'ok') {
            this.logged = null;
            return { kind: 'ok', content: loaded.content, stored: true };
        }
        if (loaded.kind === 'absent') {
            const legacy = readLegacy(this.configDir);
            if (legacy.kind === 'problem') return this.problem(legacy.reason, legacy.detail);
            this.logged = null;
            this.sayForeignKeys(legacy);
            return { kind: 'ok', content: contentFromLegacy(legacy), stored: false };
        }
        return this.problem(loaded.reason, loaded.detail);
    }

    /* a hand-made key of plugins.json that is no plugin id is left out, said once (SETTINGS-303);
     * its text may be anything, so the line holds a count */
    private sayForeignKeys(legacy: LegacyState): void {
        const count = foreignKeyCount(legacy);
        const line = `plugins.json holds ${count} entries that are no plugin id; they are left out`;
        if (count === 0) this.loggedForeign = null;
        else if (line !== this.loggedForeign) this.log(line);
        if (count > 0) this.loggedForeign = line;
    }

    /* what the old files held at our last write: the file's own record, or (a first write) the old
     * files as they are now */
    private keptSeen(): LegacySeen | undefined {
        const loaded = load(this.file);
        if (loaded.kind === 'ok') return loaded.seen;
        if (loaded.kind === 'problem') return undefined;
        const legacy = readLegacy(this.configDir);
        return legacy.kind === 'ok' ? seenOf(legacy) : undefined;
    }

    /** The old files, as they are now, are what an older GameSlate will read: record them as the
     * baseline the next start compares against (SETTINGS-295). Called by the write function once its
     * mirror has been written. Returns why it couldn't, or null. */
    rememberLegacy(): string | null {
        const now = this.now();
        if (now.kind === 'problem') return now.reason;
        if (!now.stored) return null;
        const legacy = readLegacy(this.configDir);
        if (legacy.kind === 'problem') return null;
        const seen = seenOf(legacy);
        return JSON.stringify(seen) === JSON.stringify(this.keptSeen())
            ? null
            : this.write(now.content, seen);
    }

    /**
     * What an older GameSlate reduced since our last write: a game it blocked, a plugin switch it
     * turned off. Only those are applied (a union would undo what was unblocked since), then the old
     * files become the baseline. A store with no record of the old files, or old files that are
     * damaged, change nothing: nothing is guessed (SETTINGS-295, 271).
     */
    absorbLegacy(): { kind: 'problem'; reason: string } | { kind: 'absorbed' | 'nothing' } {
        const loaded = load(this.file);
        if (loaded.kind === 'problem') return { kind: 'problem', reason: loaded.reason };
        if (loaded.kind === 'absent' || loaded.seen === undefined) return { kind: 'nothing' };
        const legacy = readLegacy(this.configDir);
        if (legacy.kind === 'problem') return { kind: 'nothing' };
        const seen = seenOf(legacy);
        if (JSON.stringify(seen) === JSON.stringify(loaded.seen)) return { kind: 'nothing' };
        const before = loaded.seen;
        const games = new Map(loaded.content.games);
        for (const id of seen.games.filter(g => !before.games.includes(g)))
            games.set(id, { ...recordOf(loaded.content, id), read: false });
        const held = new Map(loaded.content.held);
        for (const [pluginId, features] of Object.entries(seen.off)) {
            if (!isPluginId(pluginId)) continue;
            const added = features.filter(f => !(before.off[pluginId] ?? []).includes(f));
            if (added.length > 0)
                held.set(pluginId, new Set([...(held.get(pluginId) ?? []), ...added]));
        }
        const problem = this.write({ ...loaded.content, games, held }, seen);
        return problem === null ? { kind: 'absorbed' } : { kind: 'problem', reason: problem };
    }

    private problem(reason: string, detail: string): PermissionsNow {
        const line = `${reason} (${this.file}: ${detail})`;
        if (line !== this.logged) this.log(line);
        this.logged = line;
        return { kind: 'problem', reason };
    }

    /**
     * Keeps `next` whole (a temporary file and a rename, so a reader never sees half of it) and
     * reads it back. Returns the reason it wasn't kept, or null. A change that makes more than
     * MAX_GAMES records is refused.
     */
    write(next: PermissionContent, seen: LegacySeen | undefined = this.keptSeen()): string | null {
        const text = textOf(next, seen);
        if ([...next.games.values()].filter(r => !isDefault(r)).length > MAX_GAMES)
            return PERMISSIONS_FULL;
        /* the text must pass the file's own schema before it replaces the file: one that would not
         * read back must never be renamed over a good store (SETTINGS-303) */
        if (!FileSchema.safeParse(JSON.parse(text)).success) {
            this.log(
                `${PERMISSIONS_UNWRITABLE} (${this.file}: the new content fails its own schema)`,
            );
            return PERMISSIONS_UNWRITABLE;
        }
        try {
            writePrivateFileOrThrow(this.configDir, `${this.file}.tmp`, text);
            fs.renameSync(`${this.file}.tmp`, this.file);
            const back = load(this.file);
            if (back.kind !== 'ok' || textOf(back.content, back.seen) !== text) {
                this.log(`${PERMISSIONS_UNWRITABLE} (${this.file}: what was read back differs)`);
                return PERMISSIONS_UNWRITABLE;
            }
        } catch (e) {
            /* Reported: a switch that wasn't kept is said, never shown as kept */
            this.log(`${PERMISSIONS_UNWRITABLE} (${this.file}: ${errorText(e)})`);
            return PERMISSIONS_UNWRITABLE;
        }
        return null;
    }
}
