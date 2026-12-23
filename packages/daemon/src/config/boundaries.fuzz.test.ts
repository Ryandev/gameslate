import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    ClientWsMessageSchema,
    NetworkAccessBodySchema,
    PairingIdBodySchema,
    PairingSpendBodySchema,
    ServerWsMessageSchema,
} from '@gameslate/sdk';
import type { z } from 'zod';
import { AddBodySchema, RemoveBodySchema } from '../guides/guide-routes.js';
import { LaunchWrapperIpc, MAX_IPC_LINE_CHARS, type WrapperMessage } from '../ipc-server.js';
import { AcceptFilesSchema, FeatureRequestSchema, JobRequestSchema } from '../plugins/control.js';
import { fuzzParameters } from '../testing/fuzz.js';
import { IpcMessageSchema, readRequestBody } from './boundaries.js';

/*
 * Property tests of the boundaries that take JSON or bytes from a party the daemon doesn't
 * control: the WebSocket messages, the launch-wrapper IPC, and the HTTP request bodies. For any
 * JSON value or byte string a schema's `safeParse` returns a result (it never throws, never
 * hangs), a body reader returns the text it was sent whole or says it is too large, and the IPC
 * socket passes on exactly the valid messages among junk and drops the rest without a handler
 * failing. Each schema also has valid examples that it must accept, so a hostile field is tried
 * on a message that would otherwise pass. Run counts and the seed come from the
 * environment (`testing/fuzz.ts`).
 */
const PARAMS = fuzzParameters();
const TIMEOUT_MS = 60_000;

interface Entry {
    schema: z.ZodTypeAny;
    /** messages the schema accepts */
    valid: Record<string, unknown>[];
    /** an unknown key is refused (`.strict()`); otherwise it is dropped */
    strict: boolean;
}
const PIN = {
    id: 'p',
    locationId: 'l',
    layerId: 'y',
    u: 0.5,
    v: 0.5,
    world: [0, 0, 0],
    label: 'x',
    createdAt: 1,
};
const SCHEMAS: Record<string, Entry> = {
    'client WebSocket message': {
        schema: ClientWsMessageSchema,
        strict: false,
        valid: [
            { type: 'auth', lastSeq: 1 },
            { type: 'resync' },
            { type: 'spotlight', objectiveId: 'o', label: 'x' },
            { type: 'trail', trail: null },
            { type: 'pin:done', gameId: 'g', pinKey: 'k', done: true },
            { type: 'pin:resetGame', gameId: 'g' },
            { type: 'pin:custom:upsert', gameId: 'g', pin: PIN },
            { type: 'pin:custom:delete', gameId: 'g', pinId: 'p' },
        ],
    },
    'server WebSocket message': {
        schema: ServerWsMessageSchema,
        strict: false,
        valid: [
            { type: 'game:unsupported', detail: null },
            { type: 'assets:updated', gameId: 'g' },
        ],
    },
    'launch-wrapper IPC message': {
        schema: IpcMessageSchema,
        strict: false,
        valid: [
            { type: 'bridge:unsupported', detail: 'x' },
            { type: 'bridge:stopped', gameId: 'g' },
            { type: 'bridge:reading', gameId: 'g', program: 'p', pid: 2, buildId: null },
            { type: 'bridge:hello', pid: 2 },
        ],
    },
    'network access body': {
        schema: NetworkAccessBodySchema,
        strict: true,
        valid: [{ lan: true }],
    },
    'pairing id body': { schema: PairingIdBodySchema, strict: true, valid: [{ id: 'a' }] },
    'pairing code body': {
        schema: PairingSpendBodySchema,
        strict: true,
        valid: [{ code: '123456' }],
    },
    'guide add body': {
        schema: AddBodySchema,
        strict: true,
        valid: [
            { gameId: 'g', url: 'https://example.com/guide' },
            { gameId: 'g', url: 'https://example.com/guide', name: 'Guide' },
        ],
    },
    'guide remove body': {
        schema: RemoveBodySchema,
        strict: true,
        valid: [{ gameId: 'g', id: 'i' }],
    },
    'plugin feature body': {
        schema: FeatureRequestSchema,
        strict: false,
        valid: [{ pluginId: 'p', feature: 'live', on: true }],
    },
    'plugin job body': {
        schema: JobRequestSchema,
        strict: false,
        valid: [{ gameId: 'g', folder: '~/Games' }],
    },
    'plugin files body': {
        schema: AcceptFilesSchema,
        strict: false,
        valid: [{ pluginId: 'p', grants: [{ folder: '~/Games', pattern: '*.sav' }] }],
    },
};

const KEYS = fc.constantFrom(
    'type',
    'gameId',
    'pluginId',
    'url',
    'id',
    'state',
    'pin',
    'record',
    'pid',
    '__proto__',
    'constructor',
    'prototype',
);
const TYPES = fc.constantFrom(
    'auth',
    'resync',
    'spotlight',
    'trail',
    'pin:done',
    'pin:resetGame',
    'pin:custom:upsert',
    'pin:custom:delete',
    'bridge:state',
    'bridge:unsupported',
    'bridge:stopped',
    'bridge:reading',
    'bridge:problem',
    'bridge:reading-stopped',
    'bridge:hello',
    'hello',
);
/* a JSON value, and an object with a real message type and hostile fields, so the parse gets past
 * the first branch more often than arbitrary JSON would take it */
const jsonValue = fc.jsonValue({ maxDepth: 4 });
const hostileObject = fc
    .tuple(TYPES, fc.dictionary(KEYS, jsonValue, { maxKeys: 6 }))
    .map(([type, rest]) => ({ ...rest, type }));
const anyJson = fc.oneof(jsonValue, hostileObject);
const anyBytes = fc.uint8Array({ maxLength: 256 });

/* what `fn` throws, or undefined when it returns: the properties assert on it unconditionally */
const caught = (fn: () => void): unknown => {
    try {
        fn();
    } catch (e) {
        return e;
    }
    return undefined;
};

const polluted = (): boolean => (({}) as Record<string, unknown>).type !== undefined;

/* a valid message with one field made hostile, or removed: the rest stays valid, so the schema's
 * own checks on that field are what decide */
const oneHostileField = (valid: Record<string, unknown>[]): fc.Arbitrary<Record<string, unknown>> =>
    fc
        .tuple(fc.constantFrom(...valid), fc.nat(), jsonValue, fc.boolean())
        .map(([message, pick, hostile, remove]) => {
            const keys = Object.keys(message);
            const key = keys[pick % keys.length] ?? 'type';
            const { [key]: _was, ...rest } = message;
            return remove ? rest : { ...rest, [key]: hostile };
        });

/* a valid message as JSON text with a few bytes overwritten: mostly still JSON, often not */
const corruptedText = (valid: Record<string, unknown>[]): fc.Arbitrary<[string, string]> =>
    fc
        .tuple(
            fc.constantFrom(...valid.map(v => JSON.stringify(v))),
            fc.array(fc.tuple(fc.nat(), fc.nat({ max: 255 })), {
                maxLength: 4,
            }),
        )
        .map(([text, edits]) => {
            const bytes = Buffer.from(text);
            for (const [at, byte] of edits) bytes[at % bytes.length] = byte;
            return [text, bytes.toString('utf8')];
        });

describe('schema properties', () => {
    for (const [name, { schema, valid, strict }] of Object.entries(SCHEMAS)) {
        it(`${name}: accepts each valid example, and refuses or drops an unknown key`, () => {
            const results = valid.map(v => schema.safeParse(v).success);
            expect(results).toEqual(valid.map(() => true));
            const extra = valid.map(v => schema.safeParse({ ...v, unknownKey: 1 }).success);
            expect(extra).toEqual(valid.map(() => !strict));
        });

        it(
            `${name}: any JSON value parses to a typed result and any other input throws a ZodError`,
            () => {
                fc.assert(
                    fc.property(anyJson, value => {
                        const result = schema.safeParse(value);
                        expect(typeof result.success).toBe('boolean');
                        expect(result.success ? 1 : result.error.issues.length).toBeGreaterThan(0);
                        expect(polluted()).toBe(false);
                        const error = caught(() => {
                            schema.parse(value);
                        });
                        expect(error === undefined).toBe(result.success);
                        expect(error === undefined ? 'ZodError' : (error as Error).name).toBe(
                            'ZodError',
                        );
                        expect(error === undefined || error instanceof Error).toBe(true);
                    }),
                    PARAMS,
                );
            },
            TIMEOUT_MS,
        );

        it(
            `${name}: a valid message with one hostile field gives a typed result, and the same field is accepted`,
            () => {
                fc.assert(
                    fc.property(oneHostileField(valid), value => {
                        const result = schema.safeParse(value);
                        expect(typeof result.success).toBe('boolean');
                        expect(result.success ? 1 : result.error.issues.length).toBeGreaterThan(0);
                        expect(polluted()).toBe(false);
                        /* a message that is one of the examples stays accepted */
                        const same = valid.some(v => JSON.stringify(v) === JSON.stringify(value));
                        expect(!same || result.success).toBe(true);
                    }),
                    PARAMS,
                );
            },
            TIMEOUT_MS,
        );

        it(
            `${name}: a valid message's JSON text with bytes overwritten gives a SyntaxError or a typed result`,
            () => {
                fc.assert(
                    fc.property(corruptedText(valid), ([original, text]) => {
                        let json: unknown;
                        const error = caught(() => {
                            json = JSON.parse(text);
                        });
                        expect(error === undefined || error instanceof SyntaxError).toBe(true);
                        const result = error === undefined ? schema.safeParse(json) : null;
                        expect(result === null || typeof result.success === 'boolean').toBe(true);
                        /* the text left as it was is a valid message, and is accepted */
                        expect(text !== original || result?.success === true).toBe(true);
                    }),
                    PARAMS,
                );
            },
            TIMEOUT_MS,
        );
    }
});

describe('readRequestBody properties', () => {
    const request = (chunks: Uint8Array[]): IncomingMessage =>
        Object.assign(
            Readable.from(chunks.map(c => Buffer.from(c))),
            {},
        ) as unknown as IncomingMessage;

    /* a unicode text as bytes, cut into chunks anywhere (inside a character too), with a limit
     * either side of its length */
    const sent = fc
        .array(
            fc.oneof(
                fc.constantFrom('a', 'b', 'é', '€', '日本', '\u{1F600}'),
                fc.string({ unit: 'grapheme', maxLength: 3 }),
            ),
            { maxLength: 30 },
        )
        .map(parts => parts.join(''))
        .chain(text => {
            const bytes = Buffer.from(text, 'utf8');
            return fc
                .tuple(
                    fc.uniqueArray(fc.nat({ max: bytes.length }), { maxLength: 6 }),
                    fc.nat({ max: text.length + 2 }),
                )
                .map(([cuts, limit]) => {
                    const at = [0, ...cuts.sort((x, y) => x - y), bytes.length];
                    const chunks = at.slice(1).map((end, i) => bytes.subarray(at[i], end));
                    return { text, chunks, limit };
                });
        });

    it(
        'returns exactly the text sent when it fits the limit, and says too-large when it does not',
        async () => {
            await fc.assert(
                fc.asyncProperty(sent, async ({ text, chunks, limit }) => {
                    const body = await readRequestBody(request(chunks), limit);
                    expect(body).toEqual(
                        text.length <= limit ? { kind: 'text', text } : { kind: 'too-large' },
                    );
                }),
                PARAMS,
            );
        },
        TIMEOUT_MS,
    );
});

describe('launch-wrapper socket properties', () => {
    let dir = '';
    let ipc: LaunchWrapperIpc | null = null;
    afterEach(async () => {
        await ipc?.stop();
        ipc = null;
        fs.rmSync(dir, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    const sendAll = (sock: string, writes: Uint8Array[]): Promise<void> =>
        new Promise((resolve, reject) => {
            const conn = net.createConnection(sock);
            conn.on('error', reject);
            conn.on('close', () => resolve());
            conn.on('connect', () => {
                for (const w of writes) conn.write(w);
                conn.end();
            });
        });

    /* junk (bytes, or JSON the schema refuses) each ended by a newline, among known-valid lines */
    const junkWrite = fc.oneof(
        anyBytes.map(b => Buffer.concat([b, Buffer.from('\n')])),
        anyJson
            .filter(v => !IpcMessageSchema.safeParse(v).success)
            .map(v => Buffer.from(JSON.stringify(v) + '\n')),
    );
    const sentLine = fc.oneof(
        { weight: 2, arbitrary: junkWrite.map(bytes => ({ bytes, gameId: null })) },
        {
            weight: 1,
            arbitrary: fc.string({ minLength: 1, maxLength: 8 }).map(gameId => ({
                bytes: Buffer.from(JSON.stringify({ type: 'bridge:stopped', gameId }) + '\n'),
                gameId,
            })),
        },
    );

    it(
        'passes on exactly the valid messages among junk, in order, and no handler fails on any bytes',
        async () => {
            dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsfz-'));
            const sock = path.join(dir, 's');
            const messages: WrapperMessage[] = [];
            ipc = new LaunchWrapperIpc(
                sock,
                { onMessage: m => messages.push(m), onGameGone: () => undefined },
                () => null,
            );
            await ipc.start();
            const failures = vi.spyOn(console, 'error').mockImplementation(() => undefined);
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await fc.assert(
                fc.asyncProperty(fc.array(sentLine, { maxLength: 8 }), async lines => {
                    messages.length = 0;
                    const expected = lines.flatMap(l =>
                        l.gameId === null ? [] : [{ type: 'bridge:stopped', gameId: l.gameId }],
                    );
                    await sendAll(
                        sock,
                        lines.map(l => l.bytes),
                    );
                    /* the connection is closed once the daemon has read it all: the wait is for the
                     * handlers, bounded, and ends as soon as every valid line has arrived */
                    for (let i = 0; i < 2000 && messages.length < expected.length; i++)
                        await new Promise(r => setTimeout(r, 1));
                    expect(messages).toEqual(expected);
                    expect(failures).not.toHaveBeenCalled();
                }),
                /* each run opens a socket: the cap is 40 runs (fewer when GAMESLATE_FUZZ_RUNS is) */
                { ...PARAMS, numRuns: Math.min(PARAMS.numRuns ?? 1, 40) },
            );
        },
        TIMEOUT_MS,
    );

    it(
        'closes a connection whose line passes the limit with no newline, keeping nothing of it',
        async () => {
            dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gsfz-'));
            const sock = path.join(dir, 's');
            ipc = new LaunchWrapperIpc(sock, {
                onMessage: () => undefined,
                onGameGone: () => undefined,
            });
            await ipc.start();
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await fc.assert(
                fc.asyncProperty(fc.integer({ min: 1, max: 3 }), async parts => {
                    const piece = Buffer.alloc(Math.ceil((MAX_IPC_LINE_CHARS + 1) / parts), 0x61);
                    const conn = net.createConnection(sock);
                    conn.on('error', () => undefined);
                    const closed = new Promise<void>(r => conn.on('close', () => r()));
                    await new Promise(r => conn.once('connect', r));
                    for (let i = 0; i < parts; i++) conn.write(piece);
                    await closed;
                    expect(ipc?.hasBridge()).toBe(false);
                }),
                { ...PARAMS, numRuns: 3 },
            );
        },
        TIMEOUT_MS,
    );
});
