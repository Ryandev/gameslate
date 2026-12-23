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
 * hangs), a body reader keeps no more than its limit, and the IPC socket passes on only messages
 * that parsed and drops the rest without a handler failing. Run counts and the seed come from the
 * environment (`testing/fuzz.ts`).
 */
const PARAMS = fuzzParameters();
const TIMEOUT_MS = 60_000;

const SCHEMAS: Record<string, z.ZodTypeAny> = {
    'client WebSocket message': ClientWsMessageSchema,
    'server WebSocket message': ServerWsMessageSchema,
    'launch-wrapper IPC message': IpcMessageSchema,
    'network access body': NetworkAccessBodySchema,
    'pairing id body': PairingIdBodySchema,
    'pairing code body': PairingSpendBodySchema,
    'guide add body': AddBodySchema,
    'guide remove body': RemoveBodySchema,
    'plugin feature body': FeatureRequestSchema,
    'plugin job body': JobRequestSchema,
    'plugin files body': AcceptFilesSchema,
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

describe('schema properties', () => {
    for (const [name, schema] of Object.entries(SCHEMAS)) {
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
            `${name}: any bytes read as JSON text give a SyntaxError or a typed result`,
            () => {
                fc.assert(
                    fc.property(anyBytes, bytes => {
                        const text = Buffer.from(bytes).toString('utf8');
                        let json: unknown;
                        const error = caught(() => {
                            json = JSON.parse(text);
                        });
                        expect(error === undefined || error instanceof SyntaxError).toBe(true);
                        expect(typeof schema.safeParse(json).success).toBe('boolean');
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

    it(
        'returns the text only when it fits the limit, and says too-large otherwise',
        async () => {
            await fc.assert(
                fc.asyncProperty(
                    fc.array(fc.uint8Array({ maxLength: 40 }), { maxLength: 12 }),
                    fc.nat({ max: 200 }),
                    async (chunks, limit) => {
                        const body = await readRequestBody(request(chunks), limit);
                        expect(
                            body.kind === 'text'
                                ? body.text.length <= limit
                                : body.kind === 'too-large',
                        ).toBe(true);
                    },
                ),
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

    it(
        'passes on only messages that parsed, and no handler fails on any bytes',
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
            const line = anyJson.map(v => JSON.stringify(v) + '\n');
            const writes = fc.array(
                fc.oneof(
                    anyBytes,
                    line.map(l => new TextEncoder().encode(l)),
                ),
                { maxLength: 8 },
            );
            await fc.assert(
                fc.asyncProperty(writes, async w => {
                    messages.length = 0;
                    await sendAll(sock, w);
                    await new Promise(r => setTimeout(r, 5));
                    for (const m of messages)
                        expect(IpcMessageSchema.safeParse(m).success).toBe(true);
                    expect(failures).not.toHaveBeenCalled();
                }),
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
