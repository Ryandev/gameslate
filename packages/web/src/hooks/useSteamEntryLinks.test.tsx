import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '../testing/renderHook.js';
import { TOAST_MS, useToast } from './useToast.js';
import { ADDRESS_TOAST_MS, useSteamEntryLinks } from './useSteamEntryLinks.js';

/* the toast as useAppModel wires it */
function useLinks(): string | null {
    const { toastMsg, flashToast } = useToast();
    useSteamEntryLinks(flashToast);
    return toastMsg;
}

const LICENCE = 'https://github.com/Ryandev/gameslate/blob/main/LICENSE#L3';

/** Clicks a link on the page; whether the browser would follow it, and what the page then says. */
function press(hook: ReturnType<typeof open>, href: string, target = '', type = 'click') {
    const link = document.createElement('a');
    link.href = href;
    link.target = target;
    link.innerHTML = '<span>a link</span>';
    document.body.append(link);
    let followed = false;
    /* after the hook's own listener; stops jsdom's own navigation */
    const last = (e: Event) => {
        followed = !e.defaultPrevented;
        e.preventDefault();
    };
    window.addEventListener(type, last, { once: true });
    act(() => {
        const ev = new MouseEvent(type, { bubbles: true, cancelable: true });
        link.querySelector('span')?.dispatchEvent(ev);
        followed ||= !ev.defaultPrevented;
    });
    window.removeEventListener(type, last);
    link.remove();
    return { followed, says: hook.result.current };
}

let opened: { unmount: () => void } | undefined;
function open(url: string) {
    history.replaceState(null, '', url);
    const hook = renderHook(useLinks);
    opened = hook;
    return hook;
}

describe('links in the app opened from Steam', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => {
        opened?.unmount();
        vi.useRealTimers();
        history.replaceState(null, '', '/');
    });

    it.each([
        ['a new window', '_blank'],
        ['this window', ''],
    ])(
        'STEAMENTRY-02: a link to another site, for %s, opens nothing and says where it leads',
        (_, target) => {
            expect(press(open('/?steam#settings'), LICENCE, target)).toEqual({
                followed: false,
                says: 'Open this on your phone or computer: github.com/Ryandev/gameslate/blob/main/LICENSE',
            });
        },
    );

    it("STEAMENTRY-02: a page of GameSlate's own that leaves the app opens nothing either, and names no address of this PC", () => {
        const hook = open('/?steam#settings');
        for (const [href, target] of [
            ['/licences.txt', ''],
            ['/?steam#settings', '_blank'],
        ] as const)
            expect(press(hook, href, target)).toEqual({
                followed: false,
                says: 'Open this in GameSlate on your phone or computer.',
            });
    });

    it('STEAMENTRY-02: a problem report is not marked as sent, and its long address is not shown', () => {
        const hook = open('/?steam#settings');
        const sent = vi.fn();
        document.body.addEventListener('click', sent, { once: true });
        const report = 'https://github.com/Ryandev/gameslate/issues/new?title=a&body=b';
        expect(press(hook, report, '_blank').says).toBe(
            'Open this in GameSlate on your phone or computer.',
        );
        document.body.removeEventListener('click', sent);
        expect(sent).not.toHaveBeenCalled();
    });

    it('STEAMENTRY-02: the middle button opens no tab', () => {
        expect(press(open('/?steam'), LICENCE, '', 'auxclick').followed).toBe(false);
    });

    it('STEAMENTRY-02: a link inside the app works, and so does a file it saves', () => {
        const hook = open('/?steam#settings');
        for (const href of ['#settings/about', 'blob:http://localhost/1'])
            expect(press(hook, href)).toEqual({ followed: true, says: null });
    });

    it.each(['/', '/#settings', '/?other=steam', '/#steam'])(
        'STEAMENTRY-02: a phone or an ordinary browser, at %s, follows every link and says nothing',
        url => {
            expect(press(open(url), LICENCE, '_blank')).toEqual({ followed: true, says: null });
        },
    );

    it('STEAMENTRY-02: the address stays long enough to type, then goes', () => {
        const hook = open('/?steam');
        press(hook, LICENCE, '_blank');
        act(() => void vi.advanceTimersByTime(ADDRESS_TOAST_MS - 1));
        expect(ADDRESS_TOAST_MS).toBeGreaterThan(TOAST_MS);
        expect(hook.result.current).toContain('github.com');
        act(() => void vi.advanceTimersByTime(1));
        expect(hook.result.current).toBeNull();
    });
});
