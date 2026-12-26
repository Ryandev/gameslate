import { useEffect, useState } from 'react';
import { z } from 'zod';
import type { PairingView } from '@gameslate/sdk';
import { AddressFallback, QrCode, SecurityNote } from './ShareSheet.js';
import {
    NetworkNote,
    problemsOf,
    shareAddressLink,
    shareLink,
    useNetwork,
    type NetworkRead,
} from './NetworkSwitch.js';

/*
 * Connect a phone or tablet (docs/specs/first-run.md, FIRSTRUN-01, 06..08): one button on the PC's
 * own page that lets other devices connect and shows the code. The press is the yes, so what it does
 * is said beside the button first. Only the PC can press it (the PC refuses the rest, NETWORK-03);
 * another device is told the PC does it.
 */

/** The one name of the way in, the page's button and the tray's menu alike (FIRSTRUN-03); never
 * close to "Add a device", which is pairing. */
export const CONNECT_LABEL = 'Connect a phone or tablet';

export const CONNECT_BEFORE = 'Devices on your network will be able to see your game.';
export const CONNECT_AFTER =
    'Devices on your network can now see your game. Turn this off in Settings.';
export const CONNECT_KEPT = 'Devices on your network can see your game: this PC keeps it that way.';
export const CONNECT_ELSEWHERE =
    'Other devices can be let in only from GameSlate on the PC itself: open it there and press Connect a phone or tablet.';
export const CONNECT_JOINED = 'A device connected.';

/* the PC's one-time word that it was just asked for the card (the tray's choice, `gameslate
 * connect`): a POST, as answering clears it (FIRSTRUN-04). No address, query or fragment asks. */
const AskedSchema = z.object({ asked: z.boolean() });

/** Whether the PC just asked for the card: read once when the page opens, and false from any page
 * the PC doesn't say is its own. */
export function useCardAsked(): boolean {
    const [asked, setAsked] = useState(false);
    useEffect(() => {
        let stopped = false;
        fetch('/api/connect-card', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        })
            .then(async r => (r.ok ? AskedSchema.parse(await r.json()).asked : false))
            .then(said => {
                if (!stopped) setAsked(said);
            })
            .catch(() => {
                /* Recovered: the card is a courtesy and the page's own button is still there */
            });
        return () => {
            stopped = true;
        };
    }, []);
    return asked;
}

/** The page's answer from the PC's view of pairing: whether this page is the PC's own and the
 * claim (PAIRING-59) has been answered, so the button may be offered (FIRSTRUN-01). */
type Standing = 'unknown' | 'claiming' | 'pc' | 'other';
export function standingOf(view: PairingView | undefined): Standing {
    if (view === undefined) return 'unknown';
    if (view.asker !== 'pc') return 'other';
    return view.main === 'none' ? 'claiming' : 'pc';
}

/* the number of screens when the code came up, so a rise is a device that connected */
function useJoined(open: boolean, screens: number): boolean {
    const [baseline, setBaseline] = useState<number | null>(null);
    useEffect(() => {
        if (!open) setBaseline(null);
        else setBaseline(b => b ?? screens);
    }, [open, screens]);
    return open && baseline !== null && screens > baseline;
}

function Problems(props: { network: NetworkRead }) {
    return (
        <>
            {problemsOf(props.network).map(line => (
                <p key={line} className="connect-problem" role="alert">
                    {line}
                </p>
            ))}
        </>
    );
}

/** The card with the code: the link, its QR code and what it means (FIRSTRUN-01, 07, 08). */
function Code(props: {
    network: NetworkRead;
    set: (lan: boolean) => void;
    joined: boolean;
    onDone: () => void;
}) {
    const { network, joined } = props;
    const { view } = network;
    const link = shareLink(view);
    return (
        <>
            <p className="connect-line">{view?.fixed === true ? CONNECT_KEPT : CONNECT_AFTER}</p>
            {link !== null && (
                <>
                    <QrCode url={link} />
                    <p className="share-url">{link}</p>
                    <AddressFallback link={shareAddressLink(view)} />
                    <SecurityNote />
                </>
            )}
            {joined && (
                <p className="connect-joined" role="status">
                    {CONNECT_JOINED}
                </p>
            )}
            <div className="connect-actions">
                {view?.fixed !== true && (
                    <button type="button" className="tool-btn" onClick={() => props.set(false)}>
                        Turn off
                    </button>
                )}
                {joined && (
                    <button type="button" className="tool-btn" onClick={props.onDone}>
                        Done
                    </button>
                )}
            </div>
        </>
    );
}

/** What the PC's page offers a player who has not connected a device: the button with what it does
 * said first, or, once pressed (or while the network is on already), the code. */
/** The card over a running game, drawn as the scrolling pop-up the share sheet uses, so on a short
 * screen its buttons are reached by scrolling it and never lie off the screen (FIRSTRUN-01). */
export function ConnectPopup(props: {
    pairing: PairingView | undefined;
    screens: number;
    onClose: () => void;
}) {
    const { onClose } = props;
    useEffect(() => {
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);
    return (
        <div className="settings-backdrop" onClick={onClose}>
            <section
                className="settings-modal connect-modal"
                role="dialog"
                aria-label="Connect a phone or tablet"
                onClick={e => e.stopPropagation()}
            >
                <ConnectCard pairing={props.pairing} screens={props.screens} onClose={onClose} />
            </section>
        </div>
    );
}

export function ConnectCard(props: {
    pairing: PairingView | undefined;
    screens: number;
    /** where the card sits over a page that is not its own (a game is showing): a way to close it */
    onClose?: () => void;
}) {
    const { network, set } = useNetwork();
    const [done, setDone] = useState(false);
    const view = network.view;
    const joined = useJoined(view?.lan === true, props.screens);
    const standing = standingOf(props.pairing);
    if (done || view === undefined || standing === 'unknown' || standing === 'claiming')
        return null;
    if (standing === 'other')
        return view.lan ? null : (
            <section className="connect-card" aria-label={CONNECT_LABEL}>
                <h2>{CONNECT_LABEL}</h2>
                <p className="connect-line">{CONNECT_ELSEWHERE}</p>
            </section>
        );
    return (
        <section className="connect-card" aria-label={CONNECT_LABEL}>
            <h2>{CONNECT_LABEL}</h2>
            {view.lan ? (
                <Code network={network} set={set} joined={joined} onDone={() => setDone(true)} />
            ) : (
                <>
                    <p className="connect-line">{CONNECT_BEFORE}</p>
                    <NetworkNote pcOs={view.pcOs} />
                    <p className="connect-line">
                        You can turn this off in Settings, under Share with another device.
                    </p>
                    <button type="button" className="tool-btn" onClick={() => set(true)}>
                        {CONNECT_LABEL}
                    </button>
                </>
            )}
            <Problems network={network} />
            {props.onClose && (
                <button type="button" className="tool-btn connect-close" onClick={props.onClose}>
                    Close
                </button>
            )}
        </section>
    );
}
