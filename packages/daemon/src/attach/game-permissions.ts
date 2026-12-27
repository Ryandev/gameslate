import fs from 'node:fs';
import path from 'node:path';
import { PluginIdSchema } from '@gameslate/sdk';
import { z } from 'zod';
import { writePrivateFileOrThrow } from '../config/boundaries.js';
import { PluginFeatureSchema, type PluginFeature } from '../plugins/settings.js';
import { contentFromLegacy, readLegacy } from './permission-migration.js';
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

const FileSchema = z
    .object({
        version: z.literal(1),
        games: z
            .record(z.string().min(1).max(MAX_GAME_ID), RecordSchema)
            .refine(r => Object.keys(r).length <= MAX_GAMES),
        held: z.record(PluginIdSchema, z.array(PluginFeatureSchema).max(2)),
    })
    .strict();

/** The store as the code holds it: records that deviate from the defaults, and the held switches. */
export interface PermissionContent {
    games: ReadonlyMap<string, GameRecord>;
    held: ReadonlyMap<string, ReadonlySet<PluginFeature>>;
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
function textOf(content: PermissionContent): string {
    const games = [...content.games].filter(([, r]) => !isDefault(r)).sort(byKey);
    const held = [...content.held]
        .filter(([, features]) => features.size > 0)
        .map(([id, features]) => [id, [...features].sort()] as const)
        .sort(byKey);
    const file = { version: 1, games: Object.fromEntries(games), held: Object.fromEntries(held) };
    return `${JSON.stringify(file, null, 2)}\n`;
}

const byKey = (a: readonly [string, unknown], b: readonly [string, unknown]) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;

type Read =
    | { kind: 'absent' }
    | { kind: 'ok'; content: PermissionContent }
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
                },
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
            return { kind: 'ok', content: contentFromLegacy(legacy), stored: false };
        }
        return this.problem(loaded.reason, loaded.detail);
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
    write(next: PermissionContent): string | null {
        const text = textOf(next);
        if ([...next.games.values()].filter(r => !isDefault(r)).length > MAX_GAMES)
            return PERMISSIONS_FULL;
        try {
            writePrivateFileOrThrow(this.configDir, `${this.file}.tmp`, text);
            fs.renameSync(`${this.file}.tmp`, this.file);
            const back = load(this.file);
            if (back.kind !== 'ok' || textOf(back.content) !== text) {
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
