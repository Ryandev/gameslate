import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveTransport } from '../session/liveSocket.js';
import { LiveTransportContext } from '../session/liveTransportContext.js';
import { renderHook } from '../testing/renderHook.js';
import { useLiveSession } from './useLiveSession.js';

class FakeSocket {
    static last: FakeSocket;
    static OPEN = 1;
    readyState = 1;
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    constructor() {
        FakeSocket.last = this;
    }
    send = vi.fn();
    close = vi.fn();
}

beforeEach(() => vi.stubGlobal('WebSocket', FakeSocket));
afterEach(() => vi.unstubAllGlobals());

describe('useLiveSession stale page', () => {
    it('SHELL-20: a rejected hello sets pageIsStale and the link no longer reads as live', () => {
        const hook = renderHook(() => useLiveSession());
        expect(hook.result.current.pageIsStale).toBe(false);
        act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify({ type: 'hello' }) }));
        expect(hook.result.current.pageIsStale).toBe(true);
        expect(hook.result.current.connStatus).toBe('offline');
        hook.unmount();
    });

    it('SHELL-20: a rejected patch alone leaves the page as it was', () => {
        const hook = renderHook(() => useLiveSession());
        act(() => FakeSocket.last.onmessage?.({ data: JSON.stringify({ type: 'state:patch' }) }));
        expect(hook.result.current.pageIsStale).toBe(false);
        hook.unmount();
    });
});

describe('useLiveSession transport', () => {
    it('DEMO-01: the transport the page provides is opened instead of /ws', () => {
        const opened = vi.fn((): LiveTransport => new FakeSocket());
        vi.stubGlobal('WebSocket', function Forbidden() {
            throw new Error('opened /ws');
        });
        function Probe() {
            useLiveSession();
            return null;
        }
        const root = createRoot(document.createElement('div'));
        act(() =>
            root.render(
                <LiveTransportContext.Provider value={opened}>
                    <Probe />
                </LiveTransportContext.Provider>,
            ),
        );
        expect(opened).toHaveBeenCalledOnce();
        act(() => root.unmount());
    });
});
