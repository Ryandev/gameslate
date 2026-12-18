/* Settings → Share with another device's pairing (docs/specs/pairing.md, PAIRING-11, 13, 14,
 * 17, 18): on the PC's own page, Add a device, the Devices list and Reset pairing; on another
 * device, whether it's paired. The PC is the only primary (the maintainer, 2026-12-18). */
import { useState } from 'react';
import type { PairedDeviceView, PairingCode, PairingView } from '@gameslate/sdk';
import type { PairingApi } from '../hooks/usePairing.js';
import { QrCode } from './ShareSheet.js';

/** What an unpaired device is told where it can't change something (PAIRING-17). */
export const UNPAIRED_NOTE =
    'Only a paired device can change plugins or build maps. Add this device from GameSlate on the PC: Settings → Share with another device → Add a device.';
export const PAIRED_NOTE = 'This device is paired: it can install plugins and build maps.';

const lastSeen = (d: PairedDeviceView) =>
    d.connected
        ? 'Connected now'
        : `Last seen ${new Date(d.lastSeen).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;

/** The code just made: its QR code, and the landing link to open first (PAIRING-11). */
function NewCode(props: { code: PairingCode; onClose: () => void }) {
    const { code } = props;
    return (
        <div className="pairing-code">
            <p className="qr-help">
                Set up the new device first: open{' '}
                <span className="share-address-url">{code.landingLink}</span> on it and follow the
                steps, installing GameSlate&apos;s certificate, even where it&apos;s offered rather
                than asked. Then scan this code.
            </p>
            <QrCode url={code.link} />
            <p className="qr-help">
                It works once, for {Math.round(code.expiresInS / 60)} minutes.
            </p>
            <button type="button" className="tool-btn" onClick={props.onClose}>
                Done
            </button>
        </div>
    );
}

function ResetPairing(props: { onReset: () => void }) {
    const [asking, setAsking] = useState(false);
    if (!asking)
        return (
            <button type="button" className="text-link-btn" onClick={() => setAsking(true)}>
                Reset pairing…
            </button>
        );
    return (
        <div className="pairing-reset" role="alertdialog" aria-label="Reset pairing">
            <p className="qr-help">
                Remove every paired device and pending code? Each device would have to be added
                again.
            </p>
            <div className="qr-actions-row">
                <button
                    type="button"
                    className="tool-btn"
                    onClick={() => {
                        setAsking(false);
                        props.onReset();
                    }}
                >
                    Remove them all
                </button>
                <button type="button" className="tool-btn" onClick={() => setAsking(false)}>
                    Keep them
                </button>
            </div>
        </div>
    );
}

/** The PC's own page: Add a device, then the devices and pending codes, then Reset. */
function OnThePc(props: { view: Extract<PairingView, { asker: 'pc' }>; api: PairingApi }) {
    const { view, api } = props;
    return (
        <div className="pairing-pc">
            {api.code === null ? (
                <button type="button" className="tool-btn" onClick={api.add}>
                    <span>Add a device</span>
                </button>
            ) : (
                <NewCode code={api.code} onClose={api.closeCode} />
            )}
            {view.devices.length > 0 && (
                <ul className="pairing-list" aria-label="Devices">
                    {view.devices.map(d => (
                        <li key={d.id}>
                            <span className="pairing-name">{d.name}</span>
                            <span className="pairing-seen">{lastSeen(d)}</span>
                            <button
                                type="button"
                                className="text-link-btn"
                                onClick={() => api.remove(d.id)}
                            >
                                Remove
                            </button>
                        </li>
                    ))}
                </ul>
            )}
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
            {(view.devices.length > 0 || view.pending.length > 0) && (
                <ResetPairing onReset={api.reset} />
            )}
        </div>
    );
}

/** Pairing in Share, while other devices may connect. */
export function PairingSection(props: { api: PairingApi }) {
    const { view, error } = props.api;
    return (
        <>
            {view?.asker === 'pc' && <OnThePc view={view} api={props.api} />}
            {view?.asker === 'paired' && <p className="qr-help">{PAIRED_NOTE}</p>}
            {view?.asker === 'unpaired' && <p className="qr-help">{UNPAIRED_NOTE}</p>}
            {error !== null && (
                <p className="plugin-job-note is-error" role="alert">
                    {error}
                </p>
            )}
        </>
    );
}
