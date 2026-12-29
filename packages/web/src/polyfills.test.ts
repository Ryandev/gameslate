import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settingsForKind } from './ai/ai-settings.js';
import { emptyUsage } from './ai/llm-usage.js';
import { listModels, testConnection } from './ai/llm-stream.js';
import { canParse, fillMissing, timeoutSignal } from './polyfills.js';

/* the browser's own, put back after each test */
const own = {
    url: Object.getOwnPropertyDescriptors(URL).canParse,
    signal: Object.getOwnPropertyDescriptors(AbortSignal).timeout,
};
afterEach(() => {
    Object.defineProperty(URL, 'canParse', own.url);
    Object.defineProperty(AbortSignal, 'timeout', own.signal);
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('polyfills (BROWSER-09)', () => {
    it.each(['https://a.example/x', 'http://[::1]:1/', '', 'nope', 'http://'])(
        'BROWSER-09: canParse answers as the browser does: %j',
        address => {
            expect(canParse(address)).toBe(URL.canParse(address));
            expect(canParse(address, 'https://b.example')).toBe(
                URL.canParse(address, 'https://b.example'),
            );
        },
    );

    it('BROWSER-09: the timeout signal aborts as a timeout, at its time and not before', () => {
        vi.useFakeTimers();
        const signal = timeoutSignal(500);
        vi.advanceTimersByTime(499);
        expect(signal.aborted).toBe(false);
        vi.advanceTimersByTime(1);
        expect(signal.aborted).toBe(true);
        expect(signal.reason).toMatchObject({ name: 'TimeoutError' });
    });

    it("BROWSER-09: fills what's missing and leaves a browser's own alone", () => {
        const has = { canParse: (url: string | URL) => url === 'nope' };
        const lacks: { timeout?: typeof AbortSignal.timeout } = {};
        fillMissing(has, lacks);
        expect(has.canParse('nope')).toBe(true);
        expect(lacks.timeout).toBe(timeoutSignal);
    });

    it('BROWSER-09: without URL.canParse, a secure page still lists models and tests the key', async () => {
        vi.stubGlobal('location', new URL('https://pc.local:4310/'));
        Reflect.deleteProperty(URL, 'canParse');
        const s = {
            ...settingsForKind('gemini', 'pc.local'),
            apiKey: 'k',
            model: 'm',
            tokensPerDay: 1000,
        };
        const list = () => Promise.resolve(Response.json({ data: [{ id: 'models/m' }] }));
        /* the fault as it was: nothing filled, no list */
        expect(await listModels(s, list)).toMatchObject({ kind: 'unlisted' });
        fillMissing();
        expect(await listModels(s, list)).toEqual({ kind: 'listed', ids: ['m'] });
        const reply = () =>
            Promise.resolve(new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n'));
        expect(
            await testConnection(
                s,
                { usage: emptyUsage(new Date()), now: new Date(), count: () => undefined },
                reply,
            ),
        ).toEqual({ ok: true });
    });

    it.each(['main.tsx', 'demo/main.tsx'])('BROWSER-09: %s loads them first', entry => {
        const source = fs.readFileSync(path.join(import.meta.dirname, entry), 'utf8');
        expect(/^import .*$/m.exec(source)?.[0]).toMatch(/^import '\.\.?\/polyfills\.js';$/);
    });
});
