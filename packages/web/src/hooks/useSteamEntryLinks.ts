import { useEffect } from 'react';
import { leavingWords } from '../connection/steam-entry.js';
import { isSteamEntry } from '../gamepad/steamEntry.js';
import { useLatest } from './useLatest.js';

/** An address is read from a couch and typed on a phone: longer than a passing word. */
export const ADDRESS_TOAST_MS = 10_000;

/** On the entry's own opening only, a link out of the app says where it leads instead of opening
 * (STEAMENTRY-02). In the capture phase, before any link's own handler. */
export function useSteamEntryLinks(flashToast: (msg: string, ms?: number) => void): void {
    const toast = useLatest(flashToast);
    useEffect(() => {
        if (!isSteamEntry()) return;
        const onClick = (event: MouseEvent) => {
            const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
            if (!(link instanceof HTMLAnchorElement)) return;
            const words = leavingWords(link, window.location);
            if (words === null) return;
            event.preventDefault();
            /* nor does what the link does when followed, such as marking a report as sent */
            event.stopPropagation();
            toast.current(words, ADDRESS_TOAST_MS);
        };
        document.addEventListener('click', onClick, true);
        /* the middle button, which opens a tab */
        document.addEventListener('auxclick', onClick, true);
        return () => {
            document.removeEventListener('click', onClick, true);
            document.removeEventListener('auxclick', onClick, true);
        };
    }, [toast]);
}
