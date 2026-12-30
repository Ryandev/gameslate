import { useEffect, useRef, type RefObject } from 'react';
import type { SettingsPlace } from '../settings/settings-route.js';
import { isTextEntry, useArrowFocus } from '../gamepad/arrowFocus.js';
import { pressedTooSoon } from '../gamepad/firstControl.js';
import { useKeptFocus } from '../gamepad/keptFocus.js';
import { useSwitchSounds } from '../gamepad/switchSound.js';
import { DIALOGS, openDialog, pressAway } from '../gamepad/dialogs.js';
import { usePad } from '../gamepad/usePad.js';
import { isSteamEntry } from '../gamepad/steamEntry.js';

/*
 * Settings by keyboard and controller alone (docs/specs/steam-entry.md, STEAMENTRY-03): the arrows
 * and a pad's D-pad or stick move the focus, Enter and A press, Escape and B go back one step. The
 * list of pages leaves Settings on Escape as the shell does (a page's back is its previous crumb).
 */

/* a part of a page whose Escape is its own Cancel */
const ESCAPE_CANCELS = '[data-escape-cancels]';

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
    useKeptFocus(page);
    useSwitchSounds(page);
    /* the Steam entry's first control is put in focus by SettingsPage (STEAMENTRY-18, 19); a pad's
     * moves then show the ring */
    useEffect(() => {
        if (isSteamEntry()) document.documentElement.dataset.input = 'pad';
    }, []);
    /* a held Enter is not a press for the control the page has just put in focus: a browser clicks a
     * focused button for every repeat, and a controller's A comes as Enter from Steam's layouts
     * (STEAMENTRY-17); a text field types what is held. Only the first press of a hold activates anything in Settings. */
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if (!ev.repeat || (ev.key !== 'Enter' && ev.key !== ' ')) return;
            const to = ev.target;
            if (!(to instanceof Element) || isTextEntry(to)) return;
            if (page.current?.contains(to) || to.closest(DIALOGS) !== null) ev.preventDefault();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [page]);
    /* a click of the control the page has just put in focus, with no pointer (detail 0: what Enter,
     * Space and a pad's A make), is the second of a double press, not a choice: the first press opened
     * the page (STEAMENTRY-27). A finger's or a mouse's click has a detail and is never held. */
    useEffect(() => {
        const onClick = (ev: MouseEvent) => {
            if (ev.detail !== 0 || !pressedTooSoon(ev.target)) return;
            ev.preventDefault();
            ev.stopPropagation();
        };
        window.addEventListener('click', onClick, true);
        return () => window.removeEventListener('click', onClick, true);
    }, []);
    const back = backFrom(at.place, at.later, at.go);
    const latest = useRef(back);
    latest.current = back;
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== 'Escape' || ev.defaultPrevented || ev.isComposing) return;
            const dialog = openDialog(page.current);
            if (dialog !== null) {
                /* a question or sheet that is open answers its own Escape; one that does not leaves
                 * Settings where it is, and its own way out (Cancel, Close) is pressed once the
                 * others have had the key: the shell must never leave Settings under a question */
                ev.preventDefault();
                setTimeout(() => {
                    if (dialog.isConnected) pressAway(dialog);
                }, 0);
                return;
            }
            const at = document.activeElement;
            /* a field that stands in place of a row's buttons (Rename, SETTINGS-845): Escape and B
             * put it away, nothing saved, and the page stays */
            const inPlace = at?.closest(ESCAPE_CANCELS) ?? null;
            if (inPlace !== null) {
                ev.preventDefault();
                pressAway(inPlace);
                return;
            }
            const typed =
                at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement
                    ? at.value !== ''
                    : true;
            if (isTextEntry(at) && at instanceof HTMLElement && typed) {
                /* the first Escape leaves the field (what was typed stays), the second goes back; a field
                 * with nothing in it has nothing to leave, and the page's first focus may be there (a
                 * search): Escape goes back at once */
                ev.preventDefault();
                at.blur();
                return;
            }
            if (latest.current === null) {
                /* the front page, opened by the Steam entry: nothing outside Settings works by pad,
                 * so Escape and B stay here (anywhere else the shell leaves Settings, as before) */
                if (isSteamEntry()) ev.preventDefault();
                return;
            }
            ev.preventDefault();
            latest.current();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [page]);
}
