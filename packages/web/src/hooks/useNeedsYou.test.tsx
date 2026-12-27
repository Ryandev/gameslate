import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UpdatesResponse } from '@gameslate/sdk';
import { renderHook } from '../testing/renderHook.js';
import { consentState, prompt } from '../testing/consent.js';
import { useNeedsYou } from './useNeedsYou.js';

const ready = (version: string): UpdatesResponse =>
    ({
        updater: true,
        installed: '1.0.0',
        on: true,
        lastCheckAt: null,
        status: { kind: 'ready', version },
    }) as never;
const inputs = (updates: UpdatesResponse | null = null) => ({
    plugins: null,
    consent: consentState({ prompts: [prompt({ promptId: 'q1' })] }),
    updates,
});

afterEach(() => window.localStorage.clear());

describe('useNeedsYou', () => {
    it('SETTINGS-347: gives the rows and their count', () => {
        const h = renderHook(() => useNeedsYou(inputs(ready('2.0.0'))));
        expect(h.result.current.count).toBe(2);
        expect(h.result.current.rows.map(r => r.key)).toEqual(['read:q1', 'app:ready:2.0.0']);
        h.unmount();
    });

    it('SETTINGS-345: dismissing takes a row out of the rows and the count, and a reload keeps it out', () => {
        const a = renderHook(() => useNeedsYou(inputs()));
        act(() => a.result.current.dismiss('read:q1'));
        expect(a.result.current.count).toBe(0);
        a.unmount();
        const b = renderHook(() => useNeedsYou(inputs()));
        expect(b.result.current.rows).toEqual([]);
        b.unmount();
    });

    it('SETTINGS-346: the same thing stays dismissed, another version or another question returns', () => {
        const a = renderHook(() => useNeedsYou(inputs(ready('2.0.0'))));
        act(() => a.result.current.dismiss('app:ready:2.0.0'));
        a.unmount();
        const same = renderHook(() => useNeedsYou(inputs(ready('2.0.0'))));
        expect(same.result.current.rows.map(r => r.key)).toEqual(['read:q1']);
        same.unmount();
        const newer = renderHook(() => useNeedsYou(inputs(ready('2.1.0'))));
        expect(newer.result.current.rows.map(r => r.key)).toEqual(['read:q1', 'app:ready:2.1.0']);
        newer.unmount();
        const again = renderHook(() =>
            useNeedsYou({
                ...inputs(),
                consent: consentState({ prompts: [prompt({ promptId: 'q2' })] }),
            }),
        );
        expect(again.result.current.rows.map(r => r.key)).toEqual(['read:q2']);
        again.unmount();
    });

    it('SETTINGS-345: a dismissal the device made before this page is still a dismissal', () => {
        window.localStorage.setItem('gameslate.settings.dismissed', JSON.stringify(['read:q1']));
        const h = renderHook(() => useNeedsYou(inputs()));
        expect(h.result.current.rows).toEqual([]);
        act(() => h.result.current.dismiss('app:ready:2.0.0'));
        expect(
            JSON.parse(window.localStorage.getItem('gameslate.settings.dismissed') ?? '[]'),
        ).toEqual(['read:q1', 'app:ready:2.0.0']);
        h.unmount();
    });

    it('SETTINGS-347: a dismissal in one reader reaches another on the same device at once', () => {
        const page = renderHook(() => useNeedsYou(inputs()));
        const cog = renderHook(() => useNeedsYou(inputs()));
        act(() => page.result.current.dismiss('read:q1'));
        expect(cog.result.current.count).toBe(0);
        page.unmount();
        cog.unmount();
    });

    it('SETTINGS-345: with storage refused the dismissal lasts until the page reloads', () => {
        const set = window.localStorage.setItem.bind(window.localStorage);
        window.localStorage.setItem = () => {
            throw new Error('full');
        };
        try {
            const h = renderHook(() => useNeedsYou(inputs()));
            act(() => h.result.current.dismiss('read:q1'));
            expect(h.result.current.count).toBe(0);
            h.unmount();
        } finally {
            window.localStorage.setItem = set;
        }
    });

    const two = {
        plugins: null,
        consent: consentState({ prompts: [prompt({ promptId: 'a' }), prompt({ promptId: 'b' })] }),
        updates: null,
    };

    it('SETTINGS-345: two dismissals in one tick both stay', () => {
        const h = renderHook(() => useNeedsYou(two));
        act(() => {
            h.result.current.dismiss('read:a');
            h.result.current.dismiss('read:b');
        });
        expect(h.result.current.count).toBe(0);
        expect(
            JSON.parse(window.localStorage.getItem('gameslate.settings.dismissed') ?? '[]'),
        ).toEqual(['read:a', 'read:b']);
        h.unmount();
    });

    it('SETTINGS-345: a dismissal whose write failed is not undone by a later storage event', () => {
        const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('full');
        });
        try {
            const h = renderHook(() => useNeedsYou(two));
            act(() => h.result.current.dismiss('read:a'));
            act(() => {
                window.dispatchEvent(new Event('storage'));
            });
            expect(h.result.current.rows.map(r => r.key)).toEqual(['read:b']);
            h.unmount();
        } finally {
            refuse.mockRestore();
        }
    });

    it('SETTINGS-345: the list kept is the same in memory and in storage: the oldest 200', () => {
        const old = Array.from({ length: 200 }, (_, i) => `read:p${i}`);
        window.localStorage.setItem('gameslate.settings.dismissed', JSON.stringify(old));
        const asked = {
            plugins: null,
            consent: consentState({
                prompts: [prompt({ promptId: 'p0' }), prompt({ promptId: 'p200' })],
            }),
            updates: null,
        };
        const h = renderHook(() => useNeedsYou(asked));
        act(() => h.result.current.dismiss('read:p200'));
        const inMemory = h.result.current.rows.map(r => r.key);
        h.unmount();
        const reloaded = renderHook(() => useNeedsYou(asked));
        expect(inMemory).toEqual(['read:p0']);
        expect(reloaded.result.current.rows.map(r => r.key)).toEqual(inMemory);
        reloaded.unmount();
    });
});
