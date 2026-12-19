import { describe, expect, it } from 'vitest';
import { loadEngineInfo } from './engineInfo.js';

const reply =
    (status: number, body: unknown): typeof fetch =>
    () =>
        Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('the engine description', () => {
    it('DEMO-19: a build without an engine says so, as a state of its own', async () => {
        expect(await loadEngineInfo(reply(404, {}))).toEqual({ state: 'absent' });
    });
    it('DEMO-19: a description that is not one, or a failed read, is broken, never absent', async () => {
        expect((await loadEngineInfo(reply(200, { wasmSha256: 'nope' }))).state).toBe('broken');
        expect((await loadEngineInfo(reply(500, {}))).state).toBe('broken');
        const down: typeof fetch = () => Promise.reject(new Error('offline'));
        expect(await loadEngineInfo(down)).toEqual({ state: 'broken', message: 'offline' });
    });
    it('DEMO-19: a well-formed description is ready', async () => {
        const info = {
            wasmSha256: 'a'.repeat(64),
            jsSha256: 'b'.repeat(64),
            sourceOffer: 'engine/source/',
        };
        expect(await loadEngineInfo(reply(200, info))).toEqual({ state: 'ready', info });
    });
});
