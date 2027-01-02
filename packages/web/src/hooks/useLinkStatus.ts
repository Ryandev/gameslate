import { gaveUpWaiting, useReadingWait } from './useReadingWait.js';
import { useMemo, useState } from 'react';
import type { UnsupportedVersion } from '@mabelguide/sdk';
import type { ConnStatus } from '../session/liveMessages.js';
import type { ConsentState } from '../session/consent-messages.js';
import { usePcFacts } from './usePcFacts.js';
import { useStoppedReading } from './useStoppedReading.js';

/** The link's own status: connected or not, how many screens, whether a game runs. */
export function useLinkStatus() {
    const [connStatus, setConnStatus] = useState<ConnStatus>('connecting');
    const [connectedClients, setConnectedClients] = useState(1);
    const [pcFacts, setPcFacts] = usePcFacts();
    const [isGameRunning, setIsGameRunning] = useState(false);
    const [unsupportedGame, setUnsupportedGame] = useState<string | null>(null);
    const [unsupportedVersion, setUnsupportedVersion] = useState<UnsupportedVersion | null>(null);
    const [readingStopped, setReadingStopped] = useStoppedReading();
    const [registrySyncTick, setRegistrySyncTick] = useState(0);
    const [guidesTick, setGuidesTick] = useState(0);
    const [pageIsStale, setPageIsStale] = useState(false);
    const [consent, setConsent] = useState<ConsentState | null>(null);
    /* one object for the life of the screen: the socket effect depends on it */
    const setters = useMemo(
        () => ({
            setConnStatus,
            setConnectedClients,
            setPcFacts,
            setIsGameRunning,
            setUnsupportedGame,
            setUnsupportedVersion,
            setReadingStopped,
            setRegistrySyncTick,
            setGuidesTick,
            setPageIsStale,
            setConsent,
        }),
        [setPcFacts, setReadingStopped],
    );
    const waited = useReadingWait(consent, unsupportedGame !== null || readingStopped !== null);
    const told = connStatus === 'live' && !pageIsStale;
    return {
        status: {
            /* a page that can't read the PC isn't showing a live link, whatever the socket says */
            connStatus: pageIsStale ? ('offline' as const) : connStatus,
            connectedClients,
            ...pcFacts,
            isGameRunning,
            /* SHELL-32, 33: what the PC said last, which a dropped link leaves untold: neither the
             * plain words nor the developer's line they stand in for are shown then */
            unsupportedGame: connStatus === 'live' && !pageIsStale ? unsupportedGame : null,
            unsupportedVersion: connStatus === 'live' && !pageIsStale ? unsupportedVersion : null,
            /* REPORTS-25: what the PC said last, which a dropped link leaves untold: none then */
            readingStopped: connStatus === 'live' && !pageIsStale ? readingStopped : null,
            registrySyncTick,
            guidesTick,
            pageIsStale,
            /* the PC's first-time read prompt as it stands; a dropped link leaves it untold, as
             * with the stopped line (SETTINGS-107, 115) */
            consent: told ? waited : null,
            /* the PC still names a game it reads, and the page has stopped waiting for its data: the
             * card at the top of Settings must not say that no game runs (SETTINGS-897) */
            gameSilent: told && gaveUpWaiting(consent, waited),
        },
        setters,
    };
}
