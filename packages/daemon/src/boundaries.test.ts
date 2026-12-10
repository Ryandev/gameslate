import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import {
    CompletedPinsFileSchema,
    DaemonConfigFileSchema,
    fieldText,
    IpcMessageSchema,
    readRequestBody,
    wsFrameText,
    CustomPinsFileSchema,
    historyTurns,
    LlmConfigFileSchema,
    LlmRequestSchema,
    parseUpstreamLine,
    PersistedLastSessionSchema,
    readPersistedJson,
} from './boundaries.js';

describe('LLM request', () => {
    it('accepts any object and rejects non-object JSON', () => {
        expect(LlmRequestSchema.safeParse({ userMessage: 'hi', fast: true }).success).toBe(true);
        expect(LlmRequestSchema.safeParse(null).success).toBe(false);
        expect(LlmRequestSchema.safeParse([1]).success).toBe(false);
    });

    it('keeps history turns with a known role; non-string content counts as empty', () => {
        expect(
            historyTurns([
                { role: 'user', content: 'a' },
                { role: 'system', content: 'x' },
                null,
                { role: 'assistant', content: 7 },
            ]),
        ).toEqual([
            { role: 'user', content: 'a' },
            { role: 'assistant', content: '' },
        ]);
        expect(historyTurns(undefined)).toEqual([]);
    });
});

describe('llm.json', () => {
    it('needs a non-empty token; model and account are optional strings', () => {
        expect(LlmConfigFileSchema.safeParse({ token: 'sk-x' }).success).toBe(true);
        expect(LlmConfigFileSchema.safeParse({ token: '  ' }).success).toBe(false);
        expect(LlmConfigFileSchema.safeParse({ token: 'sk', model: 5 }).success).toBe(false);
        expect(LlmConfigFileSchema.safeParse(null).success).toBe(false);
    });
});

describe('parseUpstreamLine', () => {
    it.each([
        ['data: {"type":"content_block_delta","delta":{"text":"Hi"}}', { text: 'Hi' }],
        ['data: {"type":"content_block_delta","delta":{"text":""}}', null],
        ['data: {"type":"error","error":{"message":"overloaded"}}', { error: 'overloaded' }],
        ['data: {"type":"error","error":"weird"}', { error: 'Upstream Claude stream error' }],
        ['data: {"type":"error"}', { error: 'Upstream Claude stream error' }],
        ['data: {"type":"ping"}', null],
        ['data: [DONE]', null],
        ['data: {not json', null],
        ['event: content_block_delta', null],
    ])('%s', (line, expected) => expect(parseUpstreamLine(line)).toEqual(expected));
});

describe('persisted files', () => {
    it('cleans completed pins: strings only, non-array games skipped, newest 2500 kept', () => {
        const many = Array.from({ length: 2600 }, (_, i) => `p${i}`);
        const out = CompletedPinsFileSchema.parse({ a: ['x', 3, 'y'], b: 'nope', c: many });
        expect(out.a).toEqual(['x', 'y']);
        expect(out).not.toHaveProperty('b');
        expect(out.c).toHaveLength(2500);
        expect(out.c?.[0]).toBe('p100');
    });

    it('keeps the valid custom pins of a game when one is bad', () => {
        const pin = {
            id: 'c1',
            locationId: 'kokiri',
            layerId: 'f0',
            u: 0.5,
            v: 0.5,
            world: [1, 2, 3],
            label: 'Here',
            createdAt: 1,
        };
        expect(CustomPinsFileSchema.parse({ g: [pin, { id: 5 }], h: [{ bad: true }] })).toEqual({
            g: [pin],
        });
    });

    it('reads absent as undefined silently and corrupt as undefined with a warning', () => {
        const dir = mkdtempSync(path.join(os.tmpdir(), 'gs-persist-'));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        expect(
            readPersistedJson(path.join(dir, 'none.json'), PersistedLastSessionSchema),
        ).toBeUndefined();
        expect(warn).not.toHaveBeenCalled();
        const bad = path.join(dir, 'bad.json');
        writeFileSync(bad, '{"gameId": "x"');
        expect(readPersistedJson(bad, PersistedLastSessionSchema)).toBeUndefined();
        writeFileSync(bad, '{"gameId": "x", "state": {}, "updatedAt": 1}');
        expect(readPersistedJson(bad, PersistedLastSessionSchema)).toBeUndefined();
        expect(warn).toHaveBeenCalledTimes(2);
        warn.mockRestore();
    });
});

describe('launch-wrapper IPC', () => {
    const state = {
        phase: 'in_stage',
        provenance: { source: 'ram' },
        locationId: 'deku_tree',
        position: { x: Number.NaN, y: 0, z: 0, headingDeg: 0 },
        objectives: {},
        flags: {},
    };
    const without = (key: string) =>
        Object.fromEntries(Object.entries(state).filter(([k]) => k !== key));

    it('keeps a state sample with NaN floats (the strict GameState check is an open decision)', () => {
        const r = IpcMessageSchema.safeParse({ type: 'bridge:state', gameId: 'g', state });
        expect(r.success).toBe(true);
        const nullPosition = {
            ...state,
            position: null,
            enemies: [{ id: 'e', x: Number.NaN, y: 0, z: 0 }],
        };
        expect(
            IpcMessageSchema.safeParse({ type: 'bridge:state', gameId: 'g', state: nullPosition })
                .success,
        ).toBe(true);
    });
    it('keeps known capabilities and drops ones this daemon does not know', () => {
        const r = IpcMessageSchema.parse({
            type: 'bridge:state',
            gameId: 'g',
            capabilities: ['location', 'from-the-future', 7],
            state,
        });
        expect(r.type === 'bridge:state' && r.capabilities).toEqual(['location']);
    });
    it.each([
        [{ type: 'bridge:state', gameId: '', state }],
        [{ type: 'bridge:state', gameId: 'g' }],
        [{ type: 'bridge:state', gameId: 'g', state: [1] }],
        [{ type: 'bridge:state', gameId: 'g', state: 'x' }],
        /* a state the daemon would crash on reading (positionMoved, actorChange) */
        [{ type: 'bridge:state', gameId: 'g', state: without('position') }],
        [{ type: 'bridge:state', gameId: 'g', state: { ...state, position: { x: 0, y: 0 } } }],
        [{ type: 'bridge:state', gameId: 'g', state: { ...state, enemies: [{ id: 'e' }] } }],
        [{ type: 'bridge:state', gameId: 'g', state: without('flags') }],
        [{ type: 'bridge:unsupported', detail: '' }],
        [{ type: 'bridge:stopped' }],
        [{ type: 'something-else' }],
    ])('rejects %j', msg => {
        expect(IpcMessageSchema.safeParse(msg).success).toBe(false);
    });
    it('accepts unsupported and stopped messages', () => {
        expect(
            IpcMessageSchema.safeParse({ type: 'bridge:unsupported', detail: 'x.exe' }).success,
        ).toBe(true);
        expect(IpcMessageSchema.safeParse({ type: 'bridge:stopped', gameId: 'g' }).success).toBe(
            true,
        );
    });
});

describe('config.json', () => {
    it('requires a non-empty pairing token', () => {
        expect(
            DaemonConfigFileSchema.safeParse({ pairingToken: 'abc', lastKnownIp: '1.2.3.4' })
                .success,
        ).toBe(true);
        expect(DaemonConfigFileSchema.safeParse({ pairingToken: '' }).success).toBe(false);
        expect(DaemonConfigFileSchema.safeParse({}).success).toBe(false);
    });
});

describe('fieldText', () => {
    it.each([
        ['hi', 'hi'],
        [3, '3'],
        [true, 'true'],
        [{ a: 1 }, ''],
        [['x'], ''],
        [null, ''],
        [undefined, ''],
    ])('%j → %j', (v, expected) => {
        expect(fieldText(v)).toBe(expected);
    });
});

describe('wsFrameText', () => {
    it('reads every buffer shape ws delivers', () => {
        expect(wsFrameText(Buffer.from('a'))).toBe('a');
        expect(wsFrameText([Buffer.from('a'), Buffer.from('b')])).toBe('ab');
        expect(wsFrameText(new TextEncoder().encode('c').buffer)).toBe('c');
    });
});

describe('readRequestBody', () => {
    const req = (chunks: string[]): IncomingMessage =>
        Object.assign(
            Readable.from(chunks.map(c => Buffer.from(c))),
            {},
        ) as unknown as IncomingMessage;

    it('joins chunks', async () => {
        expect(await readRequestBody(req(['ab', 'cd']), 10)).toEqual({
            kind: 'text',
            text: 'abcd',
        });
    });
    it('stops once the body passes the limit', async () => {
        expect(await readRequestBody(req(['abc', 'def', 'ghi']), 5)).toEqual({ kind: 'too-large' });
    });
    it('a body exactly at the limit is fine', async () => {
        expect(await readRequestBody(req(['abcde']), 5)).toEqual({ kind: 'text', text: 'abcde' });
    });
});
