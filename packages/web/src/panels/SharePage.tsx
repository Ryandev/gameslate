/* Settings → Share with another device (docs/specs/settings.md, SETTINGS-843; network-access.md,
 * NETWORK-44): the switch, Add a device and the devices, and no more. What it all means is in Help,
 * behind the i. */
import { useEffect, useRef, useState } from 'react';
import type { NetworkAccessResponse, PairingView } from '@gameslate/sdk';
import { usedKeys } from '../gamepad/keyedInput.js';
import { managesDevices, type ManagingView, type PairingApi } from '../hooks/usePairing.js';
import { hashOfShareStep, type ShareStep } from '../settings/settings-route.js';
import { AddDevice } from './AddDevice.js';
import { DeviceList } from './DeviceList.js';
import { DeviceRow } from './DeviceRow.js';
import { DiscLine, type DiscRead } from './DiscLine.js';
import { HelpPage, WIFI_QUESTION } from './HelpPage.js';
import { NETWORK_SWITCH_LABEL, problemsOf, type NetworkRead } from './NetworkSwitch.js';
import { OptionToggle } from './PanelChrome.js';
import { UNPAIRED_NOTE } from './pairing-notes.js';
import { SettingsButton } from './SettingsButton.js';
import { SettingsIcon } from './SettingsIcons.js';

export const NO_MAIN_NOTE =
    'GameSlate has no primary device yet: the first device to open it becomes the primary device.';
/** What a device that can't add others is told in the button's place. */
export const ADD_ELSEWHERE = 'To add a device, use the primary device or the PC.';
export const PUBLIC_WIFI = 'Turn this off on public Wi-Fi.';

type PairedView = Extract<PairingView, { asker: 'paired' }>;

interface ShareProps {
    disc: DiscRead;
    network: NetworkRead;
    setNetwork: (lan: boolean) => void;
    pairing: PairingApi;
    /** the page under Share that is open, or null for Share itself */
    step: ShareStep | null;
    /** goes to a step: a history step, or in place of the address */
    goStep: (step: ShareStep | null, how?: 'step' | 'replace') => void;
}

/** A line under the switch, with the way to its answer in Help: a link of its own beside the words,
 * outside the switch, so no press on it can turn sharing off (SETTINGS-847). */
function WithHelp(props: { says: string; onHelp: () => void }) {
    return (
        <div className="share-line">
            <span>{props.says}</span>
            <a
                className="share-i"
                href={hashOfShareStep('help')}
                aria-label={WIFI_QUESTION}
                onClick={e => {
                    e.preventDefault();
                    props.onHelp();
                }}
            >
                <SettingsIcon name="about" size={22} />
            </a>
        </div>
    );
}

/** The switch and its one line, by what is true now (NETWORK-44). */
function Sharing(props: {
    network: NetworkAccessResponse;
    set: (lan: boolean) => void;
    onHelp: () => void;
}) {
    const { network } = props;
    /* Windows asks a moment after the switch goes on, so the line stays for this visit */
    const [turnedOn, setTurnedOn] = useState(false);
    if (network.fixed)
        return (
            <WithHelp
                says="This PC keeps sharing on, so other devices can always connect."
                onHelp={props.onHelp}
            />
        );
    if (!network.lan && !network.here)
        return (
            <p className="share-note">
                Other devices can be let in only from GameSlate on the PC itself.
            </p>
        );
    return (
        <div>
            <OptionToggle
                label={NETWORK_SWITCH_LABEL}
                checked={network.lan}
                onToggle={() => {
                    setTurnedOn(!network.lan);
                    props.set(!network.lan);
                }}
            />
            {network.lan ? (
                <WithHelp says={PUBLIC_WIFI} onHelp={props.onHelp} />
            ) : (
                <p className="share-line">Turn this on to use GameSlate on a phone or tablet.</p>
            )}
            {network.pcOs === 'windows' && network.here && (!network.lan || turnedOn) && (
                <p className="share-line">
                    Windows may ask whether to allow GameSlate on public and private networks.
                    Choose Allow.
                </p>
            )}
        </div>
    );
}

/** A paired device's own row, to name itself (PAIRING-137): it is shown no other. */
function ThisDevice(props: { view: PairedView; api: PairingApi }) {
    const { view, api } = props;
    return (
        <section className="settings-group">
            <h2 className="settings-group-title" id="this-device">
                This device
            </h2>
            <ul className="settings-list" aria-labelledby="this-device">
                <DeviceRow
                    device={{
                        name: view.name,
                        givenName: view.givenName,
                        title: view.givenName ?? view.name,
                        main: false,
                        seen: 'Connected now',
                    }}
                    onRename={name => api.rename(null, name)}
                    onMakeMain={null}
                    onRemove={null}
                />
            </ul>
        </section>
    );
}

/** The codes made and not yet used (PAIRING-143): one quiet row each. */
function Waiting(props: { pending: ManagingView['pending']; onCancel: (id: string) => void }) {
    if (props.pending.length === 0) return null;
    return (
        <ul className="share-waiting" aria-label="Codes waiting">
            {props.pending.map(p => (
                <li key={p.id}>
                    <span>A code is waiting · {Math.ceil(p.expiresInS / 60)} min left</span>
                    <button
                        type="button"
                        className="text-link-btn"
                        onClick={() => props.onCancel(p.id)}
                    >
                        Cancel
                    </button>
                </li>
            ))}
        </ul>
    );
}

/* why this page adds no device, by who it is to the PC */
const elsewhereNote = (view: Exclude<PairingView, ManagingView>) => {
    if (!view.hasMain) return NO_MAIN_NOTE;
    return view.asker === 'unpaired' ? UNPAIRED_NOTE : ADD_ELSEWHERE;
};

/** Who may add devices here, and the devices, while other devices may connect. */
function Devices(props: { view: PairingView; api: PairingApi }) {
    const { view, api } = props;
    if (managesDevices(view))
        return (
            <>
                <SettingsButton kind="next" onClick={api.add}>
                    Add a device
                </SettingsButton>
                <DeviceList view={view} api={api} />
                <Waiting pending={view.pending} onCancel={api.cancel} />
            </>
        );
    return (
        <>
            <p className="share-note">{elsewhereNote(view)}</p>
            {view.asker === 'paired' && <ThisDevice view={view} api={api} />}
        </>
    );
}

/** What is wrong, in the PC's words. */
function Problems(props: { lines: readonly string[] }) {
    return (
        <>
            {props.lines.map(line => (
                <p key={line} className="settings-plate update-warning" role="alert">
                    {line}
                </p>
            ))}
        </>
    );
}

function ShareHome(props: ShareProps & { from: ShareStep | null }) {
    const { network, pairing, from } = props;
    const view = network.view;
    const page = useRef<HTMLDivElement>(null);
    /* back from a step by key or controller: what opened it is in focus again (SETTINGS-159) */
    useEffect(() => {
        if (from === null || !usedKeys()) return;
        const opener = from === 'help' ? '.share-i' : '.settings-btn-next';
        page.current?.querySelector<HTMLElement>(opener)?.focus();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the page comes back
    }, []);
    const wrong = [...problemsOf(network), ...(pairing.error === null ? [] : [pairing.error])];
    return (
        <div className="settings-section share-page" ref={page}>
            <DiscLine disc={props.disc} show="problems" />
            <Problems lines={wrong} />
            {view !== undefined && (
                <Sharing
                    network={view}
                    set={props.setNetwork}
                    onHelp={() => props.goStep('help')}
                />
            )}
            {view?.lan === true && pairing.view !== undefined && (
                <Devices view={pairing.view} api={pairing} />
            )}
        </div>
    );
}

/* The code just made opens its own page, once; leaving that page takes the digits out of this
 * page's memory, and so does leaving Share. The address alone makes no code: with none it is
 * Share's own (PAIRING-141). */
function useCodePage(
    p: Pick<ShareProps, 'pairing' | 'step' | 'goStep'> & { lan: boolean | undefined },
): void {
    const { step, goStep, pairing, lan } = p;
    const { code, closeCode } = pairing;
    /* sharing went off: nobody can use the code, so its page goes too */
    const id = lan === false ? null : (code?.id ?? null);
    const opened = useRef<string | null>(null);
    const close = useRef(closeCode);
    close.current = closeCode;
    useEffect(() => {
        if (id === null) {
            if (step === 'add') goStep(null, 'replace');
            return;
        }
        if (step === 'add') opened.current = id;
        else if (opened.current === id) close.current();
        else {
            opened.current = id;
            goStep('add');
        }
    }, [id, step, goStep]);
    const held = useRef(code);
    held.current = code;
    useEffect(
        () => () => {
            if (held.current !== null) close.current();
        },
        [],
    );
}

/** Share, or the page under it that is open. */
export function SharePage(props: ShareProps) {
    const { step, pairing, network } = props;
    useCodePage({ ...props, lan: network.view?.lan });
    /* the step shown before this one, so Share knows what to put the focus back on */
    const from = useRef<ShareStep | null>(null);
    useEffect(() => {
        from.current = step;
    }, [step]);
    if (step === 'help') return <HelpPage open={WIFI_QUESTION} />;
    if (step === 'add' && pairing.code !== null && network.view?.lan === true) {
        const { code } = pairing;
        return (
            <div className="settings-section share-page">
                <Problems lines={pairing.error === null ? [] : [pairing.error]} />
                <AddDevice
                    code={code}
                    pending={managesDevices(pairing.view) ? pairing.view.pending : []}
                    network={network.view}
                    onRenew={pairing.renew}
                    onDone={() => props.goStep(null, 'replace')}
                />
            </div>
        );
    }
    return <ShareHome {...props} from={from.current} />;
}
