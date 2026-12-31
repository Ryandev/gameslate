import { useEffect } from 'react';
import type { PairingView } from '@mabelguide/sdk';

/* The PC writes into the page it serves which policy it got (`strict` for a document asked for
 * with no device cookie: a cross-site landing from http to https leaves the SameSite=Strict
 * cookie off it). A page that finds it is paired on a strict one would show its guides blank, so
 * it loads itself again, once, and the document is then asked for with the cookie (PAIRING-70). */

const RELOADED_KEY = 'mabel-strict-reload';

const servedPolicy = (): string | null =>
    document.querySelector('meta[name="mabel-policy"]')?.getAttribute('content') ?? null;

/** Whether this page was served the policy that frames no guide at all. */
export const isStrictPage = (): boolean => servedPolicy() === 'strict';

/** Reloads the page once when it is paired (a paired device or the primary device) on a strict page.
 * `reload` is the page's own reload; a test passes its own. */
export function useReloadOnStrictPage(
    asker: PairingView['asker'] | undefined,
    reload: () => void = () => window.location.reload(),
): void {
    useEffect(() => {
        if (!isStrictPage()) {
            /* a page that got the guides' policy: a later claim may reload once more */
            sessionStorage.removeItem(RELOADED_KEY);
            return;
        }
        if (asker !== 'paired' && asker !== 'primary') return;
        /* still strict after one reload (no cookie reached the document): never a loop */
        if (sessionStorage.getItem(RELOADED_KEY) !== null) return;
        sessionStorage.setItem(RELOADED_KEY, '1');
        reload();
    }, [asker, reload]);
}
