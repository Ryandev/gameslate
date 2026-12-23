import { act, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleServerMessage, type ConnCursor, type LiveSink } from '../session/liveMessages.js';
import { renderHook } from '../testing/renderHook.js';
import type { Guide } from './guides.js';
import { useGuides } from './useGuides.js';

const IGN: Guide = {
    id: 'g1',
    name: 'IGN',
    url: 'https://www.ign.com/g',
    frame: 'allowed',
    icon: false,
};
const flush = () => act(() => new Promise<void>(r => setTimeout(r, 0)));
afterEach(() => vi.unstubAllGlobals());

describe('a guide saved on another screen', () => {
    it('GUIDES-18: the PC’s guides:changed message, handled as the page handles it, brings the new guide in', async () => {
        let list: Guide[] = [];
        vi.stubGlobal('fetch', () =>
            Promise.resolve(
                new Response(JSON.stringify({ guides: { oot: list }, frameOrigins: [] })),
            ),
        );
        /* the page's own wiring: the sink's bumpGuides is the tick useGuides reads again on */
        const h = renderHook(() => {
            const [tick, setTick] = useState(0);
            return { tick, bump: () => setTick(t => t + 1), api: useGuides('oot', tick) };
        });
        await flush();
        expect(h.result.current.api.guides).toEqual([]);

        list = [IGN];
        const sink = new Proxy(
            {},
            {
                get: (_t, name) => (name === 'bumpGuides' ? h.result.current.bump : () => {}),
            },
        ) as LiveSink;
        const cursor: ConnCursor = { backoffMs: 0, sessionId: '', lastSeq: 0, resyncAsked: false };
        act(() => handleServerMessage({ type: 'guides:changed' }, cursor, sink));
        await flush();
        expect(h.result.current.api.guides).toEqual([IGN]);
    });
});
