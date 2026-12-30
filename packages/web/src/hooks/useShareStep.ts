import { useCallback, useEffect, useState } from 'react';
import { hashOfShareStep, shareStepFromHash, type ShareStep } from '../settings/settings-route.js';

/** Which page under Share is open, kept in the address bar's `#` like the page itself: Back, a
 * reload and a link return to it (SETTINGS-158). Read from the address and nothing else, so the
 * page and its breadcrumbs always agree. */
export function useShareStep() {
    const [step, setStep] = useState<ShareStep | null>(() =>
        shareStepFromHash(window.location.hash),
    );
    useEffect(() => {
        const onHash = () => setStep(shareStepFromHash(window.location.hash));
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    /** Goes to a step, or back to Share with null: a history step, or in place of the address. */
    const go = useCallback((next: ShareStep | null, how: 'step' | 'replace' = 'step') => {
        const hash = hashOfShareStep(next);
        setStep(next);
        if (how === 'replace') window.location.replace(hash);
        else window.location.hash = hash;
    }, []);
    return { step, go };
}
