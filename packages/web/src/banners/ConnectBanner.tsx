import { useEffect, useState } from 'react';
import type { PairingView } from '@gameslate/sdk';
import { useBuildAsked } from '../panels/BuildQuestionSlot.js';
import { CARD_ASKED_FOR_MS, ConnectPopup, useCardAsk } from '../panels/ConnectCard.js';
import type { StreamStatus } from './NoGameBanner.js';

/** The Connect card where a game is showing, when the PC just asked for it (the tray's choice or
 * `gameslate connect`: FIRSTRUN-03, 04). With no game the empty page holds the card already (it is
 * given the same ask). The ask is spent when the empty page has shown the card, and the PC's
 * minute stops a card that has not been shown yet, so a game started later does not bring it over
 * the game. A card that is up stays: the certificate steps on an iPhone take longer than a minute.
 * Only Close, Done, Escape, a press outside or the game stopping ends it. A refusal the PC met (the
 * tray has no room to say it) is shown whatever the page holds. */
export function ConnectBanner(props: {
    pairing: PairingView | undefined;
    away: number | null;
    stream: StreamStatus;
    /** the read question's pop-up is up (FIRSTRUN-17), known in this render */
    popUpUp?: boolean;
    recheck?: () => void;
    /** Add a device: makes the code and opens it in Settings (SETTINGS-790) */
    onAddDevice?: () => void;
}) {
    const { asked, problem } = useCardAsk();
    const buildAsked = useBuildAsked();
    const [spent, setSpent] = useState(false);
    const [closed, setClosed] = useState(false);
    const [up, setUp] = useState(false);
    const emptyPage = props.stream === 'not-streaming';
    const showing = props.stream === 'streaming' || (problem !== null && !emptyPage);
    /* never beside the build or read question's pop-up: it waits (the minute still runs) */
    const visible = asked && !spent && !closed && showing && !buildAsked && props.popUpUp !== true;
    useEffect(() => {
        if (visible) setUp(true);
    }, [visible]);
    useEffect(() => {
        if (!asked) return undefined;
        if (emptyPage) {
            setSpent(true);
            return undefined;
        }
        if (up) return undefined;
        const timer = window.setTimeout(() => setSpent(true), CARD_ASKED_FOR_MS);
        return () => window.clearTimeout(timer);
    }, [asked, emptyPage, up]);
    if (!visible) return null;
    return (
        <ConnectPopup
            pairing={props.pairing}
            away={props.away}
            told={problem}
            {...(props.recheck ? { recheck: props.recheck } : {})}
            {...(props.onAddDevice ? { onAddDevice: props.onAddDevice } : {})}
            onClose={() => setClosed(true)}
        />
    );
}
