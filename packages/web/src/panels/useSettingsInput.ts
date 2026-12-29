import { useEffect, useRef, type RefObject } from 'react';
import type { SettingsPlace } from '../settings/settings-route.js';
import { useArrowFocus } from '../gamepad/arrowFocus.js';
import { usePad } from '../gamepad/usePad.js';

/*
 * Settings by keyboard and controller alone (docs/specs/steam-entry.md, STEAMENTRY-03): the arrows
 * and a pad's D-pad or stick move the focus, Enter and A press, Escape and B go back one step. The
 * list of pages leaves Settings on Escape as the shell does (a page's back is its previous crumb).
 */

/** One step back from the page shown: the crumb before the last one, else the page's own list, else
 * Settings' list; none on the list itself, where the shell's Escape leaves Settings. */
function backFrom(
    place: SettingsPlace,
    later: readonly { onGo: () => void }[],
    go: (place: SettingsPlace) => void,
): (() => void) | null {
    if (place === null) return null;
    return later.at(-2)?.onGo ?? (later.length > 0 ? () => go(place) : () => go(null));
}

export function useSettingsInput(
    page: RefObject<HTMLElement | null>,
    at: {
        place: SettingsPlace;
        later: readonly { onGo: () => void }[];
        go: (p: SettingsPlace) => void;
    },
) {
    usePad();
    useArrowFocus(page);
    const back = backFrom(at.place, at.later, at.go);
    const latest = useRef(back);
    latest.current = back;
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== 'Escape' || ev.defaultPrevented) return;
            /* a question or sheet that is open answers its own Escape */
            if (
                page.current?.querySelector('[role="dialog"]') ??
                document.querySelector('[role="dialog"]')
            )
                return;
            if (latest.current === null) return;
            ev.preventDefault();
            latest.current();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [page]);
}
