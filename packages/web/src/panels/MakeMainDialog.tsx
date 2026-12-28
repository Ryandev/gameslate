/* Make main on the PC's own Devices list (docs/specs/only-paired.md, PAIRING-79): the question,
 * then, when the main device was another paired device, an offer to Remove it, since a lost device
 * is the reason for moving the main one. */
import { useState } from 'react';
import type { PairedDeviceView } from '@gameslate/sdk';
import type { PairingApi } from '../hooks/usePairing.js';

/** When the PC last heard from a device, always as a date: an iPad's Safari and its Home Screen
 * icon have the same name, so "Connected now" doesn't tell them apart. */
export const seenWhen = (d: PairedDeviceView): string =>
    new Date(d.lastSeen).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** What is on screen: nothing, the question about a device, or the offer to Remove the old main
 * device. */
export type MakeMainFlow =
    { kind: 'idle' } | { kind: 'asking'; id: string } | { kind: 'offer'; old: PairedDeviceView };

export const IDLE: MakeMainFlow = { kind: 'idle' };

function Question(props: {
    device: PairedDeviceView;
    old: PairedDeviceView | undefined;
    pcIsMain: boolean;
    onYes: () => void;
    onNo: () => void;
}) {
    const { device, old, pcIsMain } = props;
    const then =
        old !== undefined
            ? `${old.name} stays paired but is no longer the main device.`
            : pcIsMain
              ? "The PC's own browser stops being the main device."
              : 'GameSlate has no main device yet: this one becomes it.';
    return (
        <div
            className="pairing-reset"
            role="alertdialog"
            aria-label="Make main device"
            aria-describedby="make-main-question"
            onKeyDown={e => {
                if (e.key === 'Escape') props.onNo();
            }}
        >
            <p className="qr-help" id="make-main-question">
                Make {device.name} (last seen {seenWhen(device)}) the main device? {then}
            </p>
            <div className="qr-actions-row">
                <button type="button" className="tool-btn" onClick={props.onYes}>
                    Yes
                </button>
                {/* No is the default: it has the focus, so a stray Enter changes nothing */}
                <button type="button" className="tool-btn" autoFocus onClick={props.onNo}>
                    No
                </button>
            </div>
        </div>
    );
}

function Offer(props: {
    old: PairedDeviceView;
    api: Pick<PairingApi, 'remove'>;
    onDone: () => void;
}) {
    const { old } = props;
    return (
        <div className="pairing-reset" role="alertdialog" aria-label="Remove the old main device">
            <p className="qr-help">
                {old.name} (last seen {seenWhen(old)}) is no longer the main device. Remove it too?
            </p>
            <div className="qr-actions-row">
                <button
                    type="button"
                    className="tool-btn"
                    onClick={() => {
                        props.api.remove(old.id);
                        props.onDone();
                    }}
                >
                    Remove {old.name}
                </button>
                <button type="button" className="tool-btn" autoFocus onClick={props.onDone}>
                    Keep it
                </button>
            </div>
        </div>
    );
}

/** The question or the offer for `flow`, over the devices the PC lists. */
export function MakeMainDialog(props: {
    flow: MakeMainFlow;
    devices: readonly PairedDeviceView[];
    pcIsMain: boolean;
    api: Pick<PairingApi, 'makeMain' | 'remove'>;
    setFlow: (flow: MakeMainFlow) => void;
}) {
    const { flow, devices, api, setFlow } = props;
    const [busy, setBusy] = useState(false);
    if (flow.kind === 'idle') return null;
    if (flow.kind === 'offer')
        return <Offer old={flow.old} api={api} onDone={() => setFlow(IDLE)} />;
    const { id } = flow;
    const device = devices.find(d => d.id === id);
    if (device === undefined) return null;
    const old = devices.find(d => d.main);
    return (
        <Question
            device={device}
            old={old}
            pcIsMain={props.pcIsMain}
            onNo={() => setFlow(IDLE)}
            onYes={() => {
                if (busy) return;
                setBusy(true);
                /* makeMain says its own failure in the page's pairing error and resolves false */
                void api.makeMain(id).then(made => {
                    setBusy(false);
                    setFlow(made && old !== undefined ? { kind: 'offer', old } : IDLE);
                });
            }}
        />
    );
}
