import { useEffect, useState } from 'react';
import type { PairingView } from '@gameslate/sdk';
import { CARD_ASKED_FOR_MS, ConnectPopup, useCardAsked } from '../panels/ConnectCard.js';
import type { StreamStatus } from './NoGameBanner.js';

/** The Connect card where a game is showing, when the PC just asked for it (the tray's choice or
 * `gameslate connect`: FIRSTRUN-03, 04). With no game the empty page holds the card already. The
 * ask is spent when the empty page has shown the card, and at the minute the PC allows it, so a
 * game started later does not bring the card back over it. A refusal the PC met (the tray has no
 * room to say it) is shown whatever the page holds. */
export function ConnectBanner(props: {
    pairing: PairingView | undefined;
    away: number | null;
    stream: StreamStatus;
    recheck?: () => void;
    /** the minute the PC allows: a test's shorter one */
    askedForMs?: number;
}) {
    const { asked, problem } = useCardAsked();
    const [spent, setSpent] = useState(false);
    const [closed, setClosed] = useState(false);
    const emptyPage = props.stream === 'not-streaming';
    useEffect(() => {
        if (!asked) return undefined;
        if (emptyPage) {
            setSpent(true);
            return undefined;
        }
        const timer = window.setTimeout(
            () => setSpent(true),
            props.askedForMs ?? CARD_ASKED_FOR_MS,
        );
        return () => window.clearTimeout(timer);
    }, [asked, emptyPage, props.askedForMs]);
    const showing = props.stream === 'streaming' || (problem !== null && !emptyPage);
    if (!asked || spent || closed || !showing) return null;
    return (
        <ConnectPopup
            pairing={props.pairing}
            away={props.away}
            told={problem}
            {...(props.recheck ? { recheck: props.recheck } : {})}
            onClose={() => setClosed(true)}
        />
    );
}
