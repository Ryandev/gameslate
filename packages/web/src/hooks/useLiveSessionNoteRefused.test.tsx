import { act } from 'react';
import type { CustomMapPin } from '@mabelguide/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const NOTE: CustomMapPin = {
    id: 'n1',
    locationId: 'l',
    layerId: 'y',
    u: 0,
    v: 0,
    world: [0, 0, 0],
    label: 'n1',
    createdAt: 0,
    savedAt: 7,
};

const refusal = (savedAt: number) =>
    JSON.stringify({ type: 'ui:pinRefused', timestamp: 0, gameId: 'g', pinId: 'n1', savedAt });

beforeEach(() => {
    vi.stubGlobal('WebSocket', FakeSocket);
    localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('a refused note is said to the player', () => {
    it("NETWORK-32: the dropped note's refusal says it wasn't kept, once", () => {
        const told = vi.fn();
        const hook = renderHook(() => useLiveSession(told));
        act(() => hook.result.current.updateCustomPins(() => ({ g: [NOTE] })));
        act(() => FakeSocket.last.onmessage?.({ data: refusal(7) }));
        expect(hook.result.current.customPinsByGame).toEqual({});
        expect(told).toHaveBeenCalledOnce();
        hook.unmount();
    });

    it('NETWORK-32: a refusal of a save the page has since replaced, or never held, says nothing', () => {
        const told = vi.fn();
        const hook = renderHook(() => useLiveSession(told));
        act(() => hook.result.current.updateCustomPins(() => ({ g: [{ ...NOTE, savedAt: 8 }] })));
        act(() => FakeSocket.last.onmessage?.({ data: refusal(7) }));
        expect(hook.result.current.customPinsByGame.g).toHaveLength(1);
        act(() => hook.result.current.updateCustomPins(() => ({})));
        act(() => FakeSocket.last.onmessage?.({ data: refusal(8) }));
        expect(told).not.toHaveBeenCalled();
        hook.unmount();
    });

    it('NETWORK-32: a refusal in the same tick as the save still drops the note', () => {
        const told = vi.fn();
        const hook = renderHook(() => useLiveSession(told));
        act(() => {
            hook.result.current.updateCustomPins(() => ({ g: [NOTE] }));
            FakeSocket.last.onmessage?.({ data: refusal(7) });
        });
        expect(hook.result.current.customPinsByGame).toEqual({});
        hook.unmount();
    });
});
