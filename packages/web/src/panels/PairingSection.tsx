/* Settings → Share with another device's pairing (docs/specs/pairing.md, PAIRING-11, 13, 14,
 * 17, 18, 60, 64): on the PC's own page and the primary device's, Add a device, the Devices list and
 * Factory reset; on another device, whether it's paired and whether it is the primary device. The
 * primary device is the first to load GameSlate (the maintainer, 2026-12-22). */
import { useEffect, useRef, useState } from 'react';
import type { PairingCode, PairingView } from '@gameslate/sdk';
import { usedKeys } from '../gamepad/keyedInput.js';
import { useLatest } from '../hooks/useLatest.js';
import { managesDevices, type ManagingView, type PairingApi } from '../hooks/usePairing.js';
import { DeviceList } from './DeviceList.js';
import { DeviceRow } from './DeviceRow.js';
import { QrCode } from './ShareSheet.js';

type PairedView = Extract<PairingView, { asker: 'paired' }>;

/** What an unpaired device is told where it can't change something (PAIRING-17). */
export const UNPAIRED_NOTE =
    'Only a paired device can change plugins or build maps. Add this device from GameSlate on the PC: Settings → Share with another device → Add a device.';
export const PAIRED_NOTE = 'This device is paired: it can install plugins and build maps.';
export const NOT_MAIN_NOTE = "This isn't the primary device.";
export const NO_MAIN_NOTE =
    'GameSlate has no primary device yet: the first device to open it becomes the primary device.';

/** Said in place of the digits once wrong tries have used up the typed half; the link still works. */
export const TYPED_USED_UP_NOTE = 'The typed code no longer works: make a new code to type one.';

/** The code just made: its QR code, and the landing link to open first (PAIRING-11). */
function NewCode(props: {
    code: PairingCode;
    pending: ManagingView['pending'];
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

/** The page that manages devices: Add a device, then the devices and pending codes, then
 * Factory reset. */
function Managing(props: { view: ManagingView; api: PairingApi }) {
    const { api } = props;
    const { view } = props;
    return (
        <div className="pairing-pc">
            {api.code === null ? (
                <button type="button" className="tool-btn" onClick={api.add}>
                    <span>Add a device</span>
                </button>
            ) : (
                <NewCode code={api.code} pending={view.pending} onClose={api.closeCode} />
            )}
            <DeviceList view={props.view} api={api} />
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
            {view?.asker === 'paired' && <ThisDevice view={view} api={props.api} />}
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
