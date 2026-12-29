import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import {
    CompletedPinsFileSchema,
    DaemonConfigFileSchema,
    IpcMessageSchema,
    readRequestBody,
    wsFrameText,
    CustomPinsFileSchema,
    PersistedLastSessionSchema,
    readPersistedJson,
} from './boundaries.js';
import { boundCompletedPins } from '../player/pin-store.js';

describe('persisted files', () => {
    it('cleans completed pins: strings only, non-array games skipped, no list cut (NETWORK-41: the bound cuts, and keeps a copy)', () => {
        const many = Array.from({ length: 2600 }, (_, i) => `p${i}`);
        const out = CompletedPinsFileSchema.parse({ a: ['x', 3, 'y'], b: 'nope', c: many });
        expect(out.a).toEqual(['x', 'y']);
        expect(out).not.toHaveProperty('b');
        expect(out.c).toHaveLength(2600);
        const cut = boundCompletedPins(out);
        expect(cut.c).toHaveLength(2500);
        expect(cut.c?.[0]).toBe('p100');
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

    it.each([['Linux'], ['Windows'], [undefined]])(
        'SHELL-72: an unsupported report may say its program is %s',
        system => {
            const version = { gameId: 'g', buildId: null, ...(system ? { system } : {}) };
            expect(
                IpcMessageSchema.safeParse({ type: 'bridge:unsupported', detail: 'x', version })
                    .success,
            ).toBe(true);
        },
    );

    it('SHELL-72: a system that is not Linux or Windows is refused', () => {
        const version = { gameId: 'g', buildId: null, system: 'Plan 9' };
        expect(
            IpcMessageSchema.safeParse({ type: 'bridge:unsupported', detail: 'x', version })
                .success,
        ).toBe(false);
    });
});

describe('config.json', () => {
    /* every install from before 2026-12-12 holds a pairing token: expected, and dropped */
    it("reads an old file's pairing token without error, and keeps no copy", () => {
        expect(
            DaemonConfigFileSchema.parse({ pairingToken: 'abc', lastKnownIp: '1.2.3.4' }),
        ).toEqual({ lastKnownIp: '1.2.3.4' });
        expect(DaemonConfigFileSchema.safeParse({}).success).toBe(true);
        expect(DaemonConfigFileSchema.safeParse({ lastKnownIp: 4 }).success).toBe(false);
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
    it('#326: a character cut across two chunks comes back whole, at every byte offset', async () => {
        for (const text of ['caf\u00e9', '\u65e5', '\u{1F600}', 'a\u00e9\u65e5\u{1F600}z']) {
            const bytes = Buffer.from(text);
            for (let cut = 1; cut < bytes.length; cut++) {
                const chunks = [bytes.subarray(0, cut), bytes.subarray(cut)];
                const stream = Object.assign(
                    Readable.from(chunks),
                    {},
                ) as unknown as IncomingMessage;
                expect(await readRequestBody(stream, text.length)).toEqual({ kind: 'text', text });
            }
        }
    });
    it('stops once the body passes the limit', async () => {
        expect(await readRequestBody(req(['abc', 'def', 'ghi']), 5)).toEqual({ kind: 'too-large' });
    });
    it('a body exactly at the limit is fine', async () => {
        expect(await readRequestBody(req(['abcde']), 5)).toEqual({ kind: 'text', text: 'abcde' });
    });
});
