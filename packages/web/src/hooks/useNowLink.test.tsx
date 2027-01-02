import { describe, expect, it } from 'vitest';
import type { StreamStatus } from '../banners/NoGameBanner.js';
import { consentState } from '../testing/consent.js';
import { renderHook } from '../testing/renderHook.js';
import { useLinkStatus } from './useLinkStatus.js';
import { useNowLink } from './useNowLink.js';

describe('what the shell holds for the card at the top of Settings', () => {
    const { result } = renderHook(useLinkStatus);
    const status = { ...result.current.status, connStatus: 'live' as const, connectedClients: 3 };
    const held = (over: Partial<typeof status>, stream: StreamStatus = 'not-streaming') =>
        renderHook(() => useNowLink({ ...status, ...over }, stream)).result.current;

    it('SETTINGS-897: each thing the PC says of the game is in it', () => {
        expect(held({})).toEqual({
            stream: 'not-streaming',
            live: true,
            pageStale: false,
            unreadNotice: null,
            readingStopped: null,
            gameSilent: false,
            consent: null,
            devices: 3,
        });
        expect(held({}, 'unknown').stream).toBe('unknown');
        expect(held({ unsupportedGame: 'Not read: x' }).unreadNotice).toBe('Not read: x');
        const stopped = {
            gameId: 'g',
            plugin: 'P',
            game: 'G',
            problemId: null,
            next: { kind: 'soon' as const },
        };
        expect(held({ readingStopped: stopped }).readingStopped).toEqual(stopped);
        expect(held({ gameSilent: true }).gameSilent).toBe(true);
        expect(held({ consent: consentState() }).consent).toEqual(consentState());
    });

    it('SETTINGS-897: a page that can’t read the PC says so at once', () => {
        const now = { ...status, connStatus: 'live' as 'live' | 'offline', pageIsStale: false };
        const h = renderHook(() => useNowLink({ ...now }, 'not-streaming'));
        now.pageIsStale = true;
        now.connStatus = 'offline';
        h.rerender();
        expect(h.result.current).toMatchObject({ pageStale: true, live: false, devices: null });
    });
});
