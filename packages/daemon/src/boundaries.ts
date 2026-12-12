import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import type { CustomMapPin, GameState } from '@gameslate/sdk';
import { CustomMapPinSchema, GameCapabilitySchema, GameStateSchema } from '@gameslate/sdk';
import type WebSocket from 'ws';
import { z } from 'zod';
import { MAX_COMPLETED_PINS_PER_GAME, MAX_CUSTOM_PINS_PER_GAME } from './pin-store.js';

/*
 * Untrusted input the daemon reads, validated once here: the web app's LLM request body, the
 * upstream Claude stream, and its own persisted JSON (which a crash or hand edit can corrupt).
 */

/* Request fields stay loose (String() coercion, per-turn filtering) as the endpoint always was;
 * the schema only guarantees an object rather than any JSON value. */
export const LlmRequestSchema = z.object({
    systemPrompt: z.unknown().optional(),
    userMessage: z.unknown().optional(),
    history: z.array(z.unknown()).optional(),
    fast: z.unknown().optional(),
});
export type LlmRequest = z.infer<typeof LlmRequestSchema>;

/** A request field the endpoint coerces to text: strings and scalars as text, anything else ''. */
export function fieldText(v: unknown): string {
    if (typeof v === 'string') return v;
    return typeof v === 'number' || typeof v === 'boolean' ? String(v) : '';
}

/** ~/.config/gameslate/config.json: required, so a corrupt file is an error, not a reset. */
export const DaemonConfigFileSchema = z.object({
    pairingToken: z.string().min(1),
    lastKnownIp: z.string().optional(),
});
export type DaemonConfigFile = z.infer<typeof DaemonConfigFileSchema>;

/** ~/.config/gameslate/llm.json: the Anthropic token the daemon proxies chat with. */
export const LlmConfigFileSchema = z.object({
    token: z.string().refine(t => t.trim().length > 0, 'token is empty'),
    model: z.string().optional(),
    account: z.string().optional(),
});

const HistoryTurnSchema = z.object({
    role: z.enum(['user', 'assistant']),
    content: z.unknown(),
});
export type HistoryTurn = { role: 'user' | 'assistant'; content: string };

/** History turns with a known role; non-string content becomes '' (treated as an empty turn). */
export function historyTurns(history: readonly unknown[] | undefined): HistoryTurn[] {
    return (history ?? []).flatMap(t => {
        const r = HistoryTurnSchema.safeParse(t);
        if (!r.success) return [];
        return [
            {
                role: r.data.role,
                content: typeof r.data.content === 'string' ? r.data.content : '',
            },
        ];
    });
}

const UpstreamEventSchema = z.union([
    z.object({ type: z.literal('content_block_delta'), delta: z.object({ text: z.string() }) }),
    z.object({ type: z.literal('error'), error: z.unknown() }),
]);
const ErrorMessageSchema = z.object({ message: z.string() });

export type UpstreamEvent = { text: string } | { error: string };

/**
 * One `data:` line of the Anthropic SSE stream → text delta, error, or null for everything else
 * (pings, block starts, [DONE], keep-alive noise, and lines that aren't JSON).
 */
export function parseUpstreamLine(rawLine: string): UpstreamEvent | null {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return null;
    const json = line.slice(5).trim();
    if (!json || json === '[DONE]') return null;
    let value: unknown;
    try {
        value = JSON.parse(json);
    } catch {
        /* A partial or non-JSON line carries no event; the stream continues. */
        return null;
    }
    const evt = UpstreamEventSchema.safeParse(value);
    if (!evt.success) return null;
    if (evt.data.type === 'error') {
        const detail = ErrorMessageSchema.safeParse(evt.data.error);
        return { error: detail.success ? detail.data.message : 'Upstream Claude stream error' };
    }
    return evt.data.delta.text ? { text: evt.data.delta.text } : null;
}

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

export const CompletedPinsFileSchema = z
    .record(z.string(), z.unknown())
    .transform(byGame =>
        Object.fromEntries(
            Object.entries(byGame).flatMap(([gid, ids]) =>
                Array.isArray(ids)
                    ? [
                          [
                              gid,
                              ids
                                  .filter((x): x is string => typeof x === 'string')
                                  .slice(-MAX_COMPLETED_PINS_PER_GAME),
                          ],
                      ]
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
        if (valid.length > 0) out[gid] = valid.slice(-MAX_CUSTOM_PINS_PER_GAME);
    }
    return out;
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
        console.warn(`[gameslate] Ignoring ${file}: ${where}${issue?.message ?? 'invalid'}`);
    } catch (e) {
        console.warn(`[gameslate] Ignoring ${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
    return undefined;
}

/** Writes one of the daemon's own files (owner-only). A failure loses player data, so say so. */
export function writePrivateFile(dir: string, file: string, text: string): void {
    try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        fs.writeFileSync(file, text, { mode: 0o600 });
    } catch (e) {
        console.error(
            `[gameslate] Could not save ${file}: ${e instanceof Error ? e.message : String(e)}`,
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
    console.error(`[gameslate] ${where} handler failed:`, e);
}

export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A WebSocket frame as text, whichever buffer shape `ws` delivered it in. */
export function wsFrameText(raw: WebSocket.RawData): string {
    if (Buffer.isBuffer(raw)) return raw.toString('utf8');
    return (Array.isArray(raw) ? Buffer.concat(raw) : Buffer.from(raw)).toString('utf8');
}

export type RequestBody = { kind: 'text'; text: string } | { kind: 'too-large' };

/** The request body as text, or too-large once it passes maxChars (the rest is not read). */
export function readRequestBody(req: IncomingMessage, maxChars: number): Promise<RequestBody> {
    return new Promise((resolve, reject) => {
        let body = '';
        const onData = (chunk: Buffer): void => {
            body += chunk.toString('utf8');
            if (body.length <= maxChars) return;
            req.off('data', onData);
            req.pause();
            resolve({ kind: 'too-large' });
        };
        req.on('data', onData);
        req.on('end', () => resolve({ kind: 'text', text: body }));
        req.on('error', reject);
    });
}

/*
 * Launch wrapper → daemon IPC (one JSON object per line). The wrapper is the daemon's own CLI, so
 * cli.ts sends `IpcMessage` and the compiler keeps both sides in step.
 *
 * The state is checked only for the shape the daemon reads: GameState's required fields, a position
 * (or null) and actors with their coordinates. The full schema already ran in the wrapper, where the
 * plugin sandbox's host parses every poll (live-sandbox.ts); a player position read as no number
 * mid-load is made null before that, by the sandbox's guest in a plugin built with sdk 0.4.5 and
 * by the host for an older one (MAP-11, the maintainer, 2026-12-12). Before
 * 2026-12-10 it was only required to be an object, and a state without `position` crashed the
 * state diff (`positionMoved`) instead of being refused here.
 */
const AnyNumberSchema = z.custom<number>(v => typeof v === 'number', 'expected a number');
const BridgeActorsSchema = z
    .array(z.object({ x: AnyNumberSchema, y: AnyNumberSchema, z: AnyNumberSchema }).passthrough())
    .optional();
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
        enemies: BridgeActorsSchema,
        npcs: BridgeActorsSchema,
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
    z.object({ type: z.literal('bridge:unsupported'), detail: z.string().min(1) }),
    z.object({ type: z.literal('bridge:stopped'), gameId: z.string().min(1) }),
    /* a wrapper's first message on each connection: the daemon reads only its descendants */
    z.object({ type: z.literal('bridge:hello'), pid: z.number().int().gt(1) }),
]);
export type IpcMessage = z.input<typeof IpcMessageSchema>;
export type IpcMessageParsed = z.output<typeof IpcMessageSchema>;
