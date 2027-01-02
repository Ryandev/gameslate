import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { StringDecoder } from 'node:string_decoder';
import createDebug from 'debug';
import type { CustomMapPin, GameState } from '@mabelguide/sdk';
import {
    CustomMapPinSchema,
    GameCapabilitySchema,
    GameStateSchema,
    PluginSaidSchema,
    ProblemRecordSchema,
    ProgramSystemSchema,
} from '@mabelguide/sdk';
import type WebSocket from 'ws';
import { z } from 'zod';
import {
    GuideSchema,
    MAX_GUIDES_PER_GAME,
    type Guide,
    type Guides,
} from '../guides/guide-store.js';

/*
 * Untrusted input the daemon reads, validated once here: its own persisted JSON (which a crash or
 * hand edit can corrupt), launch-wrapper IPC and request bodies.
 */

/** ~/.config/mabel/config.json: a corrupt file is an error, not a reset. Every install from
 * before 2026-12-12 also holds a `pairingToken`, which no longer guards anything (access.ts): the
 * schema drops it without error, and the next write leaves it out. */
export const DaemonConfigFileSchema = z.object({
    lastKnownIp: z.string().optional(),
    /** Settings' "Let other devices on this network connect"; absent is off
     * (docs/specs/network-access.md) */
    lanAccess: z.boolean().optional(),
    /** Settings → Plugins' "Check for plugin updates"; absent is on, or off where the
     * install said so (PLUGINS-100, updates-start.ts) */
    checkForPluginUpdates: z.boolean().optional(),
});
export type DaemonConfigFile = z.infer<typeof DaemonConfigFileSchema>;

/* `plugin` is the plugin build whose code read the state: a file without it predates the
 * record, so it fails here like any invalid file (ignored, with a warning). */
export const PersistedLastSessionSchema = z.object({
    gameId: z.string(),
    plugin: z.object({ id: z.string(), version: z.string() }),
    state: GameStateSchema,
    updatedAt: z.number(),
});
export type PersistedLastSession = {
    gameId: string;
    plugin: { id: string; version: string };
    state: GameState;
    updatedAt: number;
};

/* Neither pins schema cuts a game's list: boundRecords (pin-store.ts) does, so what it cuts is kept
 * beside the file (NETWORK-41). */
export const CompletedPinsFileSchema = z
    .record(z.string(), z.unknown())
    .transform(byGame =>
        Object.fromEntries(
            Object.entries(byGame).flatMap(([gid, ids]) =>
                Array.isArray(ids)
                    ? [[gid, ids.filter((x): x is string => typeof x === 'string')]]
                    : [],
            ),
        ),
    );

/* One bad pin shouldn't cost the player every other pin they placed, so pins are kept one by one. */
export const CustomPinsFileSchema = z.record(z.string(), z.unknown()).transform(byGame => {
    const out: Record<string, CustomMapPin[]> = {};
    for (const [gid, pins] of Object.entries(byGame)) {
        if (!Array.isArray(pins)) continue;
        const valid = pins.flatMap(p => {
            const r = CustomMapPinSchema.safeParse(p);
            return r.success ? [r.data] : [];
        });
        if (valid.length > 0) out[gid] = valid;
    }
    return out;
});

/** The guides read from the file, and what was left out and why (GUIDES-10). */
export interface GuidesRead {
    guides: Guides;
    dropped: string[];
}

/** The guides file: each guide is checked again as a new one is (a file edited by hand, or by an
 * older build, can't put a plain-http or home-network address in a frame). One that fails, a game
 * that isn't a list, a game past the limit and an id already used are left out and named in
 * `dropped`, so the daemon can keep the file as it was before the next save overwrites it. */
export const GuidesFileSchema = z
    .record(z.string(), z.unknown())
    .transform((byGame): GuidesRead => {
        const guides: Guides = {};
        const dropped: string[] = [];
        const ids = new Set<string>();
        for (const [gid, list] of Object.entries(byGame)) {
            if (!Array.isArray(list)) {
                dropped.push(`${gid}: not a list of guides`);
                continue;
            }
            const valid: Guide[] = [];
            for (const g of list) {
                const r = GuideSchema.safeParse(g);
                if (!r.success) {
                    dropped.push(`${gid}: ${r.error.issues[0]?.message ?? 'invalid'}`);
                } else if (ids.has(r.data.id)) {
                    dropped.push(`${gid}: id ${r.data.id} is used twice`);
                } else if (valid.length >= MAX_GUIDES_PER_GAME) {
                    dropped.push(`${gid}: more than ${MAX_GUIDES_PER_GAME} guides`);
                } else {
                    ids.add(r.data.id);
                    valid.push(r.data);
                }
            }
            if (valid.length > 0) guides[gid] = valid;
        }
        return { guides, dropped };
    });

/**
 * Reads one of the daemon's own JSON files. Absent is expected (first run) and gives undefined;
 * a corrupt file is reported and also gives undefined, so the daemon starts with that data empty
 * instead of refusing to serve the game.
 */
export function readPersistedJson<T>(
    file: string,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): T | undefined {
    if (!fs.existsSync(file)) return undefined;
    try {
        const parsed = schema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
        if (parsed.success) return parsed.data;
        const issue = parsed.error.issues[0];
        const where = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
        console.warn(`[mabel] Ignoring ${file}: ${where}${issue?.message ?? 'invalid'}`);
    } catch (e) {
        /* Recovered: a persisted file that can't be read or parsed is warned about and ignored
         * (undefined), so the caller starts from its default */
        console.warn(`[mabel] Ignoring ${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
    return undefined;
}

/** Like `writePrivateFile`, but a failure throws: for data the player typed, where a route must
 * answer that it was not kept rather than 200. */
export function writePrivateFileOrThrow(
    dir: string,
    file: string,
    text: string | Uint8Array,
): void {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, text, { mode: 0o600 });
}

/** Writes one of the daemon's own files (owner-only). A failure loses player data, so say so. */
export function writePrivateFile(dir: string, file: string, text: string | Uint8Array): void {
    try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(file, text, { mode: 0o600 });
    } catch (e) {
        /* Recovered: a failed save is logged with the file and the reason; the data stays in memory
         * for this run and is written again by the next save */
        console.error(
            `[mabel] Could not save ${file}: ${e instanceof Error ? e.message : String(e)}`,
        );
    }
}

/**
 * For socket message handlers: a frame that isn't JSON is dropped quietly (clients and old
 * wrappers send noise), but any other error is a bug in the handler and is logged, since throwing
 * inside a socket event would take the daemon down.
 */
export function reportHandlerError(where: string, e: unknown): void {
    if (e instanceof SyntaxError) return;
    console.error(`[mabel] ${where} handler failed:`, e);
}

/** A WebSocket frame as text, whichever buffer shape `ws` delivered it in. */
export function wsFrameText(raw: WebSocket.RawData): string {
    if (Buffer.isBuffer(raw)) return raw.toString('utf8');
    return (Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw)).toString('utf8');
}

export type RequestBody = { kind: 'text'; text: string } | { kind: 'too-large' };

/** The request body as text, or too-large once it passes maxChars (the rest is not read). */
const debugBodies = createDebug('mabel:boundaries');

/** The answer to a body that never arrived whole (the client reset the connection mid-body):
 * the request ends there, never as an unhandled rejection that stops the daemon. */
export function abortedBody(res: ServerResponse): (e: unknown) => void {
    return e => {
        debugBodies('request body aborted: %s', e instanceof Error ? e.message : String(e));
        if (res.headersSent) return;
        res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'the request body did not arrive' }));
    };
}

export function readRequestBody(req: IncomingMessage, maxChars: number): Promise<RequestBody> {
    return new Promise((resolve, reject) => {
        let body = '';
        /* a character's bytes may be split across two chunks: the decoder holds the part until the rest comes */
        const decoder = new StringDecoder('utf8');
        const onData = (chunk: Buffer): void => {
            body += decoder.write(chunk);
            if (body.length <= maxChars) return;
            req.off('data', onData);
            req.pause();
            resolve({ kind: 'too-large' });
        };
        req.on('data', onData);
        req.on('end', () => {
            body += decoder.end();
            if (body.length > maxChars) resolve({ kind: 'too-large' });
            else resolve({ kind: 'text', text: body });
        });
        req.on('error', reject);
    });
}

/*
 * Launch wrapper → daemon IPC (one JSON object per line). The wrapper is the daemon's own CLI, so
 * cli.ts sends `IpcMessage` and the compiler keeps both sides in step.
 *
 * The state is checked only for the shape the daemon reads: GameState's required fields, a position
 * (or null) and actors with their coordinates, which only a boss may lack (MAP-230). The full schema
 * already ran in the wrapper, where the plugin sandbox's host parses every poll (live-sandbox.ts);
 * a player position read as no number mid-load is made null before that, by the sandbox's guest in
 * a plugin built with sdk 0.4.5 and by the host for an older one (MAP-11, the maintainer,
 * 2026-12-12). Before 2026-12-10 it was only required to be an object, and a state without
 * `position` crashed the state diff (`positionMoved`) instead of being refused here.
 */
const AnyNumberSchema = z.custom<number>(v => typeof v === 'number', 'expected a number');
const COORDINATES = { x: AnyNumberSchema, y: AnyNumberSchema, z: AnyNumberSchema };
const BridgeNpcSchema = z.object(COORDINATES).passthrough();
/* `EnemyActorSchema`'s rule for a place (MAP-230), and only that: its whole check ran in the
 * wrapper. ipc-server.test.ts sends every case and compares the two. */
const BridgeEnemySchema = z
    .object(COORDINATES)
    .partial()
    .extend({ boss: z.unknown() })
    .passthrough()
    .refine(actor => {
        const given = [actor.x, actor.y, actor.z].filter(v => v !== undefined).length;
        return given === 3 || (given === 0 && actor.boss === true);
    });
const BridgeStateShapeSchema = z
    .object({
        phase: z.string(),
        locationId: z.string(),
        position: z
            .object({
                x: AnyNumberSchema,
                y: AnyNumberSchema,
                z: AnyNumberSchema,
                headingDeg: AnyNumberSchema,
            })
            .passthrough()
            .nullable(),
        enemies: z.array(BridgeEnemySchema).optional(),
        npcs: z.array(BridgeNpcSchema).optional(),
        objectives: z.record(z.string(), z.unknown()),
        flags: z.record(z.string(), z.unknown()),
    })
    .passthrough();
const BridgeStateSchema = z.custom<GameState>(v => BridgeStateShapeSchema.safeParse(v).success, {
    message:
        'state lacks a field the daemon reads (phase, locationId, position, objectives, flags or actor coordinates)',
});
/* An older wrapper may list a capability this daemon doesn't know: keep the ones it does. */
const CapabilitiesSchema = z.array(z.unknown()).transform(caps =>
    caps.flatMap(c => {
        const r = GameCapabilitySchema.safeParse(c);
        return r.success ? [r.data] : [];
    }),
);
export const IpcMessageSchema = z.discriminatedUnion('type', [
    z.object({
        type: z.literal('bridge:state'),
        gameId: z.string().min(1),
        stateSchemaVersion: z.number().optional(),
        capabilities: CapabilitiesSchema.optional(),
        /* the plugin build that read the state; wrappers from before 2026-12-08 don't send it */
        plugin: z.object({ id: z.string().min(1), version: z.string().min(1) }).optional(),
        state: BridgeStateSchema,
    }),
    z.object({
        type: z.literal('bridge:unsupported'),
        detail: z.string().min(1),
        /* a game a plugin knows, in a version none verified (SHELL-37): the daemon says it in its
         * own words from these two, so a wrapper's text never reaches the screen's sentence */
        version: z
            .object({
                gameId: z.string().min(1).max(200),
                buildId: z.string().max(200).nullable(),
                /* the program's system, as the matcher read it (SHELL-72) */
                system: ProgramSystemSchema.optional(),
            })
            .strict()
            .optional(),
    }),
    /* the game of an earlier `bridge:unsupported` is gone or read: taken back only while that line
     * is the one shown (SHELL-33) */
    z.object({ type: z.literal('bridge:unsupported-gone'), detail: z.string().min(1) }),
    z.object({ type: z.literal('bridge:stopped'), gameId: z.string().min(1) }),
    /* a wrapper opened a game: the process it reads and the build matched (SETTINGS-71). The
     * daemon cleans the name, and takes the plugin and the words from its own records. */
    z.object({
        type: z.literal('bridge:reading'),
        gameId: z.string().min(1),
        program: z.string().max(4096),
        pid: z.number().int().gt(1),
        buildId: z.string().max(200).nullable(),
    }),
    /* a plugin's failure in the wrapper, as the wrapper's core recorded it: a plugin record only,
     * no text (docs/specs/reports.md, REPORTS-16); beside it, never in it, what the plugin's
     * error said, plain, for the PC's own page (REPORTS-26) */
    z.object({
        type: z.literal('bridge:problem'),
        record: ProblemRecordSchema.refine(r => r.source === 'plugin', 'a plugin record'),
        said: PluginSaidSchema.optional(),
    }),
    /* the plugin failed a read of the game (REPORTS-25), once a run of failures, after the
     * record's own bridge:problem: the record names the plugin and the game, and no text */
    z.object({
        type: z.literal('bridge:reading-stopped'),
        record: ProblemRecordSchema.refine(r => r.source === 'plugin', 'a plugin record'),
        /** as `ReadingStopped`'s, sent again when it changes; absent from an older wrapper (REPORTS-61) */
        retryInMs: z.number().int().nonnegative().nullable().optional(),
    }),
    /* a wrapper's first message on each connection: the daemon reads only its descendants */
    z.object({ type: z.literal('bridge:hello'), pid: z.number().int().gt(1) }),
]);
export type IpcMessage = z.input<typeof IpcMessageSchema>;
export type IpcMessageParsed = z.output<typeof IpcMessageSchema>;
