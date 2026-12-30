import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { focusFirstControlWhenReady, notePlaced } from '../gamepad/firstControl.js';
import { usedKeys } from '../gamepad/keyedInput.js';
import { isSteamEntry } from '../gamepad/steamEntry.js';
import type { SettingsPageId, SettingsPlace } from '../settings/settings-route.js';

/** What the home list returns to (SETTINGS-159): its scroll position, and the row that was
 * opened, which takes the focus again. */
/* Where the player has been inside this page, by address, so that going back to the one before is told
 * from going on to another of the same depth (a system's list to one of its games, and back). */
function nextTrail(trail: string[], address: string): 'on' | 'back' | 'same' {
    if (address === trail.at(-1)) return 'same';
    if (address === trail.at(-2)) {
        trail.pop();
        return 'back';
    }
    trail.push(address);
    return 'on';
}

export function useKeptPlace(
    place: SettingsPlace,
    later: readonly { href: string }[],
    page: RefObject<HTMLDivElement | null>,
) {
    const left = useRef<{ from: SettingsPageId; scrollTop: number } | null>(null);
    const last = useRef<SettingsPlace | undefined>(undefined);
    const trail = useRef<string[]>(['']);
    const stopFirst = useRef<() => void>(() => undefined);
    useEffect(() => () => stopFirst.current(), []);
    /* the page inside the page, as two plain values: a new array each render must not run the effect */
    const depth = later.length;
    const address = later.at(-1)?.href ?? '';
    useLayoutEffect(() => {
        const el = page.current;
        if (el === null) return;
        stopFirst.current();
        const started = last.current === undefined;
        const moved = last.current !== place;
        /* a page inside a page (a game's permissions, a plugin's page) is a new page too (STEAMENTRY-18) */
        /* deeper, or sideways to another page of the same depth (a system's list to one of its games):
         * both are new pages. Going back is not: the page left is returned to (its own row has the focus) */
        if (moved) trail.current = [address];
        const step = moved ? 'same' : nextTrail(trail.current, address);
        const deeper = step === 'on' && depth > 0;
        /* a key or a controller opened it (or the Steam entry did): the first control of the page, or of
         * the list, is in focus, ringed (STEAMENTRY-14, 18, 19); a touch or a click leaves it as it was */
        const focusFirst = () => {
            if (usedKeys() || isSteamEntry()) stopFirst.current = focusFirstControlWhenReady(el);
        };
        if (place === null) {
            const kept = left.current;
            left.current = null;
            if (kept !== null) {
                el.scrollTop = kept.scrollTop;
                const row = el.querySelector<HTMLElement>(`[data-page="${kept.from}"]`);
                row?.focus({ preventScroll: true });
                if (row !== null) notePlaced(row);
                /* a page that was short or long leaves the row off screen: the ring must show (STEAMENTRY-03) */
                row?.scrollIntoView({ block: 'nearest' });
            } else if (started) focusFirst();
        } else if (moved || deeper) {
            if (moved && !last.current) left.current = { from: place, scrollTop: el.scrollTop };
            el.scrollTop = 0;
            focusFirst();
        }
        last.current = place;
    }, [place, depth, address, page]);
}
