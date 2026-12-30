import { useCallback, useEffect, useRef } from 'react';
import type { ShareStep } from '../settings/settings-route.js';
import { managesDevices, type PairingApi } from './usePairing.js';

/** The page of the code just made (PAIRING-141): it opens once, by itself. Leaving it, or Share,
 * takes the digits out of this page's memory. The address alone makes no code: with none it is
 * Share's own. Returns what Done does. */
export function useCodePage(p: {
    pairing: PairingApi;
    /** whether other devices may connect; undefined until the PC says */
    lan: boolean | undefined;
    step: ShareStep | null;
    goStep: (step: ShareStep | null, how?: 'step' | 'replace') => void;
}): () => void {
    const { step, goStep, pairing, lan } = p;
    const { code, closeCode } = pairing;
    /* sharing went off, or this device may no longer add others: nobody can use the code here */
    const id = lan === false || !managesDevices(pairing.view) ? null : (code?.id ?? null);
    const opened = useRef<string | null>(null);
    const close = useRef(closeCode);
    close.current = closeCode;
    /* the page is a step of this visit's own, so Share is one step back; `back` once that is asked */
    const way = useRef<'address' | 'step' | 'back'>('address');
    const leave = useCallback(() => {
        if (way.current === 'step') {
            way.current = 'back';
            window.history.back();
        } else if (way.current === 'address') goStep(null, 'replace');
        /* 'back': already on its way */
    }, [goStep]);
    useEffect(() => {
        if (step !== 'add') way.current = 'address';
        /* a code asked for before Help was opened must not pull the player out of it */
        if (step === 'help') close.current();
    }, [step]);
    useEffect(() => {
        if (id === null) {
            if (step === 'add') leave();
            return;
        }
        if (step === 'add') opened.current = id;
        else if (opened.current === id) close.current();
        else {
            opened.current = id;
            way.current = 'step';
            goStep('add');
        }
    }, [id, step, goStep, leave]);
    useEffect(() => () => close.current(), []);
    return leave;
}
