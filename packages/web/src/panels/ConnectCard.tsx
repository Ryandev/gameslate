import {
    createContext,
    type ComponentProps,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from 'react';
import { z } from 'zod';
import { SECURITY_NOTICE, type PairingView } from '@mabelguide/sdk';
import { LandingQr, LandingWords } from './LandingCode.js';
import { CodeNote, ConnectThen } from './ConnectThen.js';
import {
    NetworkNote,
    NO_PRIMARY_CODE,
    problemsOf,
    useNetwork,
    type NetworkRead,
} from './NetworkSwitch.js';

/*
 * Connect a phone or tablet (docs/specs/first-run.md, FIRSTRUN-01, 06..08): one button on the PC's
 * own page that lets other devices connect and shows the code. The press is the yes, so what it does
 * is said beside the button first. Only the PC can press it (the PC refuses the rest, NETWORK-03);
 * another device is shown no card. With the code up the card is: what to scan, the code, its
 * address and the buttons beside it, and the long explanation behind "About this connection".
 */

/** How long the PC's page may still be told that the card was asked for (the daemon's minute). */
export const CARD_ASKED_FOR_MS = 60_000;

/** The one name of the way in, the page's button and the tray's menu alike (FIRSTRUN-03); never
 * close to "Add a device", which is pairing. */
export const CONNECT_LABEL = 'Connect a phone or tablet';

export const CONNECT_BEFORE =
    'Devices on your network will be able to connect, but only a device you pair will see your game.';
export const CONNECT_AFTER =
    'Devices on your network can now connect, but only a device you pair sees your game. Turn this off in Settings.';
export const CONNECT_KEPT =
    'Devices on your network can connect, but only a device you pair sees your game: this PC keeps it that way.';
export const CONNECT_JOINED = 'A device connected.';

/* the PC's one-time word that it was just asked for the card (the tray's choice, `mabel
 * connect`): a POST, as answering clears it (FIRSTRUN-04). No address, query or fragment asks. */
const AskedSchema = z.object({ asked: z.boolean(), problem: z.string().nullable().optional() });

/** What the PC said when this page opened: whether it just asked for the card, and why it could
 * not turn the network on when it tried (the tray has no room to say it). */
export interface CardAsk {
    asked: boolean;
    problem: string | null;
}

/** Whether the PC just asked for the card: read once when the page opens, and false from any page
 * the PC doesn't say is its own. */
export function useCardAsked(): CardAsk {
    const [ask, setAsk] = useState<CardAsk>({ asked: false, problem: null });
    useEffect(() => {
        let stopped = false;
        fetch('/api/connect-card', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        })
            .then(async r => (r.ok ? AskedSchema.parse(await r.json()) : null))
            .then(said => {
                if (!stopped && said) setAsk({ asked: said.asked, problem: said.problem ?? null });
            })
            .catch(() => {
                /* Recovered: the card is a courtesy and the page's own button is still there */
            });
        return () => {
            stopped = true;
        };
    }, []);
    return ask;
}

const CardAskContext = createContext<CardAsk>({ asked: false, problem: null });

/** Reads the PC's ask once, for the banner over a game and the empty page's card alike. */
export function CardAskProvider(props: { children: ReactNode }) {
    const ask = useCardAsked();
    return <CardAskContext.Provider value={ask}>{props.children}</CardAskContext.Provider>;
}

/** The PC's ask, as read when the page opened (nothing asked until it answers). */
export const useCardAsk = (): CardAsk => useContext(CardAskContext);

/** The page's answer from the PC's view of pairing: whether this page is the PC's own and the
 * claim (PAIRING-59) has been answered, so the button may be offered (FIRSTRUN-01). */
type Standing = 'unknown' | 'claiming' | 'pc' | 'other';
export function standingOf(view: PairingView | undefined): Standing {
    if (view === undefined) return 'unknown';
    if (view.asker !== 'pc') return 'other';
    return view.main === 'none' ? 'claiming' : 'pc';
}

/* The device count that says "A device connected." (FIRSTRUN-08): the screens that are not on the
 * PC, as the PC counts them. The baseline is the first count told after the code came up; it
 * falls with the count, so a device that leaves and another that joins is seen; and once said, the
 * line stays until the card is closed or the network turned off (a phone's screen locking must
 * not take it away). */
function useJoined(open: boolean, away: number | null): boolean {
    const [seen, setSeen] = useState<{ baseline: number | null; said: boolean }>({
        baseline: null,
        said: false,
    });
    useEffect(() => {
        if (!open) {
            setSeen(s => (s.baseline === null && !s.said ? s : { baseline: null, said: false }));
            return;
        }
        if (away === null) return;
        setSeen(s => {
            const baseline = s.baseline === null ? away : Math.min(s.baseline, away);
            const said = s.said || away > baseline;
            return baseline === s.baseline && said === s.said ? s : { baseline, said };
        });
    }, [open, away]);
    return open && seen.said;
}

/** How long after the window gets focus the Connect press is ignored: a page of another site can
 * open a window over this one so that a double-click lands the second click here (FIRSTRUN-01). */
export const FOCUS_QUIET_MS = 500;

function useJustFocused(): () => boolean {
    const at = useRef<number | null>(null);
    useEffect(() => {
        const focused = () => {
            at.current = Date.now();
        };
        window.addEventListener('focus', focused);
        return () => window.removeEventListener('focus', focused);
    }, []);
    return () => at.current !== null && Date.now() - at.current < FOCUS_QUIET_MS;
}

function Problems(props: { lines: readonly string[] }) {
    return (
        <>
            {props.lines.map(line => (
                <p key={line} className="connect-problem" role="alert">
                    {line}
                </p>
            ))}
        </>
    );
}

/** The card with the code (FIRSTRUN-01, 07, 08): what to scan, the code, its address and the
 * buttons beside it; the rest of what it means behind "About this connection". */
function Code(props: {
    network: NetworkRead;
    set: (lan: boolean) => void;
    joined: boolean;
    onDone: () => void;
    onClose: (() => void) | undefined;
}) {
    const { network, joined } = props;
    const { view } = network;
    /* none can connect: there is no address to show (NETWORK-10) */
    const shown = view?.lan === true ? view : null;
    const fixed = view?.fixed === true;
    return (
        <>
            {joined && (
                <p className="connect-joined" role="status">
                    {CONNECT_JOINED}
                </p>
            )}
            {shown !== null && (
                <>
                    <p className="connect-line connect-scan">Scan this with your phone's camera</p>
                    <div className="connect-code">
                        <LandingQr network={shown} />
                        <div className="connect-side">
                            <LandingWords network={shown} />
                            <div className="connect-actions">
                                {!fixed && (
                                    <button
                                        type="button"
                                        className="tool-btn"
                                        onClick={() => props.set(false)}
                                    >
                                        Turn off
                                    </button>
                                )}
                                {joined ? (
                                    <button
                                        type="button"
                                        className="tool-btn"
                                        onClick={props.onDone}
                                    >
                                        Done
                                    </button>
                                ) : (
                                    props.onClose && (
                                        <button
                                            type="button"
                                            className="tool-btn connect-close"
                                            onClick={props.onClose}
                                        >
                                            Close
                                        </button>
                                    )
                                )}
                            </div>
                        </div>
                    </div>
                </>
            )}
            {shown !== null && <ConnectThen />}
            {view && <CodeNote pcOs={view.pcOs} />}
            <details className="connect-about">
                <summary>About this connection</summary>
                <p className="connect-line">{fixed ? CONNECT_KEPT : CONNECT_AFTER}</p>
                {shown !== null && <p className="qr-help share-security">{SECURITY_NOTICE}</p>}
            </details>
        </>
    );
}

/** The card over a running game, drawn as a scrolling pop-up, so on a short
 * screen its buttons are reached by scrolling it and never lie off the screen (FIRSTRUN-01). */
export function ConnectPopup(props: {
    pairing: PairingView | undefined;
    away: number | null;
    told?: string | null;
    recheck?: () => void;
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
                <ConnectCard
                    pairing={props.pairing}
                    away={props.away}
                    told={props.told ?? null}
                    full
                    {...(props.recheck ? { recheck: props.recheck } : {})}
                    onClose={onClose}
                />
            </section>
        </div>
    );
}

/** The card before the press: what it does said first, and the button (FIRSTRUN-01). */
function Before(props: {
    pcOs: 'windows' | 'other';
    onPress: () => void;
    onClose: (() => void) | undefined;
}) {
    return (
        <>
            <p className="connect-line">{CONNECT_BEFORE}</p>
            <NetworkNote pcOs={props.pcOs} />
            <p className="connect-line">
                You can turn this off in Settings, under Share with another device.
            </p>
            <div className="connect-actions">
                <button type="button" className="tool-btn" onClick={props.onPress}>
                    {CONNECT_LABEL}
                </button>
                {props.onClose && (
                    <button
                        type="button"
                        className="tool-btn connect-close"
                        onClick={props.onClose}
                    >
                        Close
                    </button>
                )}
            </div>
        </>
    );
}

/** What the tray met, while it still holds: the network is off and nothing was pressed since. */
function stillTold(told: string | null | undefined, on: boolean, pressed: boolean): string[] {
    return told && !on && !pressed ? [told] : [];
}

/** The card's title. Opened from the small button, which goes as it opens, it takes the focus the
 * button had, so the keyboard, a pad and a screen reader go on from the card and not from the top of
 * the page (FIRSTRUN-01). */
function CardTitle({ opened }: { opened: boolean }) {
    const title = useRef<HTMLHeadingElement>(null);
    useEffect(() => {
        if (opened) title.current?.focus();
    }, [opened]);
    return (
        <h2 ref={title} tabIndex={-1}>
            {CONNECT_LABEL}
        </h2>
    );
}

/** What the PC's page offers a player: the button with what it does said first, or, once pressed
 * (or while the network is on already), the code. The empty page offers a small button that opens
 * it (`small`; so does any page once a device is paired), and the whole card says what the press
 * does before it is pressed (`full` is the tray's ask and the pop-up: always whole). */
function PcCard(props: {
    pairing: PairingView | undefined;
    /** the screens that are not on the PC (`null` until the PC says) */
    away: number | null;
    /** why the PC could not turn the network on when it was asked (the tray's choice) */
    told?: string | null;
    full?: boolean;
    /** the small button first, whether or not a device is paired (FIRSTRUN-01) */
    small?: boolean;
    /** reads who this page is again, after a press the PC refused (a reset under an open page) */
    recheck?: () => void;
    /** where the card sits over a page that is not its own (a game is showing): a way to close it */
    onClose?: () => void;
}) {
    const { network, set, refresh } = useNetwork();
    const [done, setDone] = useState(false);
    const [opened, setOpened] = useState(false);
    /* a press made here has been answered (or is on its way): the tray's refusal is stale then */
    const [pressed, setPressed] = useState(false);
    const justFocused = useJustFocused();
    const view = network.view;
    const joined = useJoined(view?.lan === true, props.away);
    const standing = standingOf(props.pairing);
    const refused = network.error;
    /* a press the PC refused for want of a primary device, by its code and not its words */
    const noMain = network.code === NO_PRIMARY_CODE;
    /* a press the PC refused for want of a primary device: who this page is is read again, and the
     * claim made if Mabel has none now (once for each refusal) */
    const recheck = useRef(props.recheck);
    recheck.current = props.recheck;
    useEffect(() => {
        /* on the PC's own page only: another device's page never gets back the right to claim */
        if (noMain && standing === 'pc') recheck.current?.();
    }, [noMain, refused, standing]);
    if (done || standing !== 'pc') return null;
    const paired = props.pairing?.asker === 'pc' && props.pairing.devices.length > 0;
    if ((paired || props.small === true) && props.full !== true && !opened)
        return (
            <button
                type="button"
                className="tool-btn connect-small"
                data-connect-card=""
                onClick={() => setOpened(true)}
            >
                {CONNECT_LABEL}
            </button>
        );
    /* what the tray met stays only while the network is still off and nothing was pressed since */
    const lines = [...stillTold(props.told, view?.lan === true, pressed), ...problemsOf(network)];
    if (view === undefined)
        return refused === null ? null : (
            <section className="connect-card" data-connect-card="" aria-label={CONNECT_LABEL}>
                <CardTitle opened={opened} />
                <Problems lines={lines} />
                <button type="button" className="tool-btn" onClick={refresh}>
                    Try again
                </button>
            </section>
        );
    return (
        <section className="connect-card" data-connect-card="" aria-label={CONNECT_LABEL}>
            <CardTitle opened={opened} />
            {view.lan ? (
                <Code
                    network={network}
                    set={set}
                    joined={joined}
                    onDone={props.onClose ?? (() => setDone(true))}
                    onClose={props.onClose}
                />
            ) : (
                <Before
                    pcOs={view.pcOs}
                    onPress={() => {
                        if (justFocused()) return;
                        setPressed(true);
                        set(true);
                    }}
                    onClose={props.onClose}
                />
            )}
            <Problems lines={lines} />
        </section>
    );
}

/** Where the PC's own page offers a phone or tablet its link (FIRSTRUN-01 to 09); nothing on any
 * other device, which reads nothing of the network for it. */
export function ConnectCard(props: ComponentProps<typeof PcCard>) {
    return standingOf(props.pairing) === 'pc' ? <PcCard {...props} /> : null;
}
