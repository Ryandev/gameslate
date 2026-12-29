/* Settings → Share with another device's pairing (docs/specs/pairing.md, PAIRING-11, 13, 14,
 * 17, 18, 60, 64): on the PC's own page and the primary device's, Add a device, the Devices list and
 * Factory reset; on another device, whether it's paired and whether it is the primary device. The
 * primary device is the first to load GameSlate (the maintainer, 2026-12-22). */
import { useEffect, useRef, useState } from 'react';
import type { PairedDeviceView, PairingCode, PairingView } from '@gameslate/sdk';
import { usedKeys } from '../gamepad/keyedInput.js';
import { useLatest } from '../hooks/useLatest.js';
import { managesDevices, type PairingApi } from '../hooks/usePairing.js';
import { numberedDevices } from './device-names.js';
import { IDLE, MakeMainDialog, type MakeMainFlow } from './MakeMainDialog.js';
import { RemoveDeviceDialog } from './RemoveDeviceDialog.js';
import { SettingsButton } from './SettingsButton.js';
import { QrCode } from './ShareSheet.js';

/** What an unpaired device is told where it can't change something (PAIRING-17). */
export const UNPAIRED_NOTE =
    'Only a paired device can change plugins or build maps. Add this device from GameSlate on the PC: Settings → Share with another device → Add a device.';
export const PAIRED_NOTE = 'This device is paired: it can install plugins and build maps.';
export const MAIN_NOTE =
    'This is the primary device: it can add and remove devices, and install plugins and build maps.';
export const NOT_MAIN_NOTE = "This isn't the primary device.";
export const NO_MAIN_NOTE =
    'GameSlate has no primary device yet: the first device to open it becomes the primary device.';

const lastSeen = (d: PairedDeviceView) =>
    d.connected
        ? 'Connected now'
        : `Last seen ${new Date(d.lastSeen).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;

/** Said in place of the digits once wrong tries have used up the typed half; the link still works. */
export const TYPED_USED_UP_NOTE = 'The typed code no longer works: make a new code to type one.';

/** The code just made: its QR code, and the landing link to open first (PAIRING-11). */
function NewCode(props: {
    code: PairingCode;
    pending: Extract<PairingView, { asker: 'pc' | 'primary' }>['pending'];
    onClose: () => void;
}) {
    const { code } = props;
    const typedUsedUp = props.pending.some(p => p.id === code.id && p.typedUsedUp === true);
    const block = useRef<HTMLDivElement>(null);
    const done = useRef<HTMLButtonElement>(null);
    /* the code just came up: by key or controller, the player wants Done, and the ring is on it; the
     * code, its QR and its words are brought wholly into view whatever the input (STEAMENTRY-15) */
    useEffect(() => {
        if (usedKeys()) done.current?.focus({ preventScroll: true });
        block.current?.scrollIntoView?.({ block: 'nearest' });
    }, [code.id]);
    return (
        <div className="pairing-code" ref={block}>
            <p className="qr-help">
                Set up the new device first: open{' '}
                <span className="share-address-url">{code.landingLink}</span> on it and follow the
                steps, installing GameSlate&apos;s certificate, even where it&apos;s offered rather
                than asked. Then scan this code.
            </p>
            <QrCode url={code.link} />
            {typedUsedUp ? (
                <p className="qr-help">{TYPED_USED_UP_NOTE}</p>
            ) : (
                <p className="qr-help">
                    Or type this code:{' '}
                    <strong className="pairing-short-code">{code.shortCode}</strong>
                </p>
            )}
            <p className="qr-help">
                It works once, for {Math.round(code.expiresInS / 60)} minutes.
            </p>
            <button type="button" className="tool-btn" ref={done} onClick={props.onClose}>
                Done
            </button>
        </div>
    );
}

/** What the confirmation says: the maintainer's own words, the same as the tray's message box
 * and the command's question (PAIRING-62; the daemon's factory-reset-words.ts, which this package
 * can't import). */
export const FACTORY_RESET_QUESTION =
    'Factory reset GameSlate? Every device is removed, including the primary one. The next device to open GameSlate becomes the primary device.';

/** The button, and on a tap a confirmation dialog with Yes and No, No the default: a tap that
 * is dismissed or not confirmed changes nothing (PAIRING-62). */
function FactoryReset(props: { onReset: () => Promise<unknown> }) {
    const [asking, setAsking] = useState(false);
    if (!asking)
        return (
            <button type="button" className="text-link-btn" onClick={() => setAsking(true)}>
                Factory reset…
            </button>
        );
    const close = () => setAsking(false);
    return (
        <div
            className="pairing-reset"
            role="alertdialog"
            aria-modal="true"
            aria-label="Factory reset"
            aria-describedby="factory-reset-question"
            onKeyDown={e => {
                if (e.key === 'Escape') close();
            }}
        >
            <p className="qr-help" id="factory-reset-question">
                {FACTORY_RESET_QUESTION}
            </p>
            <div className="qr-actions-row">
                <button
                    type="button"
                    className="tool-btn"
                    onClick={() => {
                        close();
                        /* a refused reset shows in the page's pairing error (the hook sets it) */
                        void props.onReset();
                    }}
                >
                    Yes
                </button>
                {/* No is the default: it has the focus, so a stray Enter changes nothing */}
                <button type="button" className="tool-btn" autoFocus onClick={close}>
                    No
                </button>
            </div>
        </div>
    );
}

/** Who the primary device is, when the PC's own page says (PAIRING-64). */
function mainLine(view: Extract<PairingView, { asker: 'pc' | 'primary' }>): string | null {
    if (view.asker === 'primary') return MAIN_NOTE;
    if (view.main === 'pc') return "The primary device is this PC's own browser.";
    const main = view.devices.find(d => d.main);
    return main === undefined ? null : `The primary device is ${main.name}.`;
}

/** One device in the list, a settings row (SETTINGS-740): its name and, if it is the primary device,
 * a pill; when it was seen on a line below; Remove, which asks first (SETTINGS-742), and, on the
 * PC's own page, Make primary (PAIRING-79: the route is the PC's alone). */
function DeviceRow(props: {
    device: PairedDeviceView;
    onRemove: () => void;
    onMakeMain: (() => void) | null;
}) {
    const { device: d } = props;
    return (
        <li className="settings-row device-row">
            <span className="plugin-row-text">
                <span className="device-title">
                    <span className="settings-row-title">{d.name}</span>
                    {d.main && <span className="device-pill">Primary device</span>}
                </span>
                <span className="plugin-row-line pairing-seen">{lastSeen(d)}</span>
            </span>
            {/* the primary device is removed by a factory reset only (PAIRING-60) */}
            {!d.main && (
                <span className="device-buttons">
                    <SettingsButton kind="danger" onClick={props.onRemove}>
                        Remove
                    </SettingsButton>
                    {props.onMakeMain !== null && (
                        <SettingsButton kind="plain" onClick={props.onMakeMain}>
                            Make primary
                        </SettingsButton>
                    )}
                </span>
            )}
        </li>
    );
}

/** The page that manages devices: Add a device, then the devices and pending codes, then
 * Factory reset. */
function Managing(props: {
    view: Extract<PairingView, { asker: 'pc' | 'primary' }>;
    api: PairingApi;
}) {
    const { api } = props;
    /* the names as the list shows them: two of one name are numbered (SETTINGS-741) */
    const devices = numberedDevices(props.view.devices);
    const view = { ...props.view, devices };
    const main = mainLine(view);
    const [flow, setFlow] = useState<MakeMainFlow>(IDLE);
    const [removing, setRemoving] = useState<string | null>(null);
    const removed = devices.find(d => d.id === removing);
    return (
        <div className="pairing-pc">
            {main !== null && <p className="qr-help">{main}</p>}
            {api.code === null ? (
                <button type="button" className="tool-btn" onClick={api.add}>
                    <span>Add a device</span>
                </button>
            ) : (
                <NewCode code={api.code} pending={view.pending} onClose={api.closeCode} />
            )}
            {devices.length > 0 && (
                <section className="settings-group">
                    <ul className="settings-list" aria-label="Devices">
                        {devices.map(d => (
                            <DeviceRow
                                key={d.id}
                                device={d}
                                onRemove={() => setRemoving(d.id)}
                                onMakeMain={
                                    view.asker === 'pc'
                                        ? () => setFlow({ kind: 'asking', id: d.id })
                                        : null
                                }
                            />
                        ))}
                    </ul>
                </section>
            )}
            {removed !== undefined && (
                <RemoveDeviceDialog
                    device={removed}
                    onRemove={api.remove}
                    onDone={() => setRemoving(null)}
                />
            )}
            <MakeMainDialog
                flow={flow}
                devices={devices}
                pcIsMain={view.asker === 'pc' && view.main === 'pc'}
                api={api}
                setFlow={setFlow}
            />
            {view.pending.length > 0 && (
                <ul className="pairing-list" aria-label="Pending codes">
                    {view.pending.map(p => (
                        <li key={p.id}>
                            <span className="pairing-name">Pairing code</span>
                            <span className="pairing-seen">
                                {Math.ceil(p.expiresInS / 60)} min left
                            </span>
                            <button
                                type="button"
                                className="text-link-btn"
                                onClick={() => api.cancel(p.id)}
                            >
                                Cancel
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {(view.devices.length > 0 ||
                view.pending.length > 0 ||
                (view.asker === 'pc' && view.main === 'pc')) && (
                <FactoryReset onReset={api.reset} />
            )}
        </div>
    );
}

/** Pairing in Share, while other devices may connect. */
export function PairingSection(props: { api: PairingApi }) {
    const { view, error } = props.api;
    /* closing Settings without Done drops the code, so reopening shows no old digits */
    const latest = useLatest(props.api);
    useEffect(
        () => () => {
            if (latest.current.code !== null) latest.current.closeCode();
        },
        [latest],
    );
    return (
        <>
            {managesDevices(view) && <Managing view={view} api={props.api} />}
            {view?.asker === 'paired' && <p className="qr-help">{PAIRED_NOTE}</p>}
            {view?.asker === 'unpaired' && <p className="qr-help">{UNPAIRED_NOTE}</p>}
            {(view?.asker === 'paired' || view?.asker === 'unpaired') && (
                <p className="qr-help">{view.hasMain ? NOT_MAIN_NOTE : NO_MAIN_NOTE}</p>
            )}
            {error !== null && (
                <p className="plugin-job-note is-error" role="alert">
                    {error}
                </p>
            )}
        </>
    );
}
