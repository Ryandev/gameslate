import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { focusFirstControlWhenReady } from '../gamepad/firstControl.js';
import { usedKeys } from '../gamepad/keyedInput.js';
import { isSteamEntry } from '../gamepad/steamEntry.js';
import type { SettingsPageId, SettingsPlace } from '../settings/settings-route.js';

/** What the home list returns to (SETTINGS-159): its scroll position, and the row that was
 * opened, which takes the focus again. */
export function useKeptPlace(
    place: SettingsPlace,
    depth: number,
    page: RefObject<HTMLDivElement | null>,
) {
    const left = useRef<{ from: SettingsPageId; scrollTop: number } | null>(null);
    const last = useRef<SettingsPlace | undefined>(undefined);
    const lastDepth = useRef(0);
    const stopFirst = useRef<() => void>(() => undefined);
    useEffect(() => () => stopFirst.current(), []);
    useLayoutEffect(() => {
        const el = page.current;
        if (el === null) return;
        stopFirst.current();
        const started = last.current === undefined;
        const moved = last.current !== place;
        /* a page inside a page (a game's permissions, a plugin's page) is a new page too (STEAMENTRY-18) */
        const deeper = !moved && depth > lastDepth.current;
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
                /* a page that was short or long leaves the row off screen: the ring must show (STEAMENTRY-03) */
                row?.scrollIntoView({ block: 'nearest' });
            } else if (started) focusFirst();
        } else if (moved || deeper) {
            if (moved && !last.current) left.current = { from: place, scrollTop: el.scrollTop };
            el.scrollTop = 0;
            focusFirst();
        }
        last.current = place;
        lastDepth.current = depth;
    }, [place, depth, page]);
}
