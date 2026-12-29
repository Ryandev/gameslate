/* Make main on the PC's own Devices list (docs/specs/only-paired.md, PAIRING-79): the question,
 * then, when the main device was another paired device, an offer to Remove it, since a lost device
 * is the reason for moving the main one. */
import { useEffect, useState } from 'react';
import type { PairedDeviceView } from '@gameslate/sdk';
import type { PairingApi } from '../hooks/usePairing.js';
import { listedDevice } from './device-names.js';
import { SettingsPopup } from './SettingsPopup.js';

/* how long the offer's Remove stays disabled after it appears: a double-click on Make main must
 * not go on to unpair the old main device */
export const OFFER_ARMS_MS = 1000;

/** When the PC last heard from a device, always as a date: an iPad's Safari and its Home Screen
 * icon have the same name, so "Connected now" doesn't tell them apart. */
export const seenWhen = (d: PairedDeviceView): string =>
    new Date(d.lastSeen).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** What Remove does to a device: the Make main offer's and the Devices list's popups say it alike. */
export const removeGoes = (d: PairedDeviceView): string =>
    `${d.name} (last seen ${seenWhen(d)}) is unpaired and must be paired again to come back.`;

/** What is on screen: nothing, the question about a device, or the offer to Remove the old main
 * device. */
export type MakeMainFlow =
    { kind: 'idle' } | { kind: 'asking'; id: string } | { kind: 'offer'; old: PairedDeviceView };

export const IDLE: MakeMainFlow = { kind: 'idle' };

/* what goes and what stays when a device becomes the main device */
function consequences(old: PairedDeviceView | undefined, pcIsMain: boolean) {
    if (old !== undefined)
        return {
            goes: `${old.name} is no longer the main device.`,
            stays: `${old.name} stays paired.`,
        };
    if (pcIsMain)
        return {
            goes: "The PC's own browser stops being the main device.",
            stays: 'Every paired device stays paired.',
        };
    return {
        goes: 'Nothing: GameSlate has no main device yet, so this one becomes it.',
        stays: 'Every paired device stays paired.',
    };
}

/* The question has its own state and is gone when closed, so a second Make main starts clean. A
 * refusal is said here in the open box (SETTINGS-432), not in the page's error, which the next
 * read clears. */
function Question(props: {
    device: PairedDeviceView;
    old: PairedDeviceView | undefined;
    pcIsMain: boolean;
    api: Pick<PairingApi, 'makeMain'>;
    setFlow: (flow: MakeMainFlow) => void;
}) {
    const { device, old, api, setFlow } = props;
    const [busy, setBusy] = useState(false);
    const [said, setSaid] = useState<string | null>(null);
    const confirm = () => {
        if (busy) return;
        setBusy(true);
        setSaid(null);
        /* the answer is handled in the then: a refusal is said in this box, nothing is left to await */
        void api.makeMain(device.id).then(answer => {
            setBusy(false);
            if (answer !== null) setSaid(answer);
            else setFlow(old !== undefined ? { kind: 'offer', old } : IDLE);
        });
    };
    return (
        <SettingsPopup
            title={`Make ${device.name} the main device?`}
            {...consequences(old, props.pcIsMain)}
            confirm="Make main"
            kind="next"
            busy={busy}
            /* a move under way can't be called off: its answer is still to come */
            onCancel={() => {
                if (!busy) setFlow(IDLE);
            }}
            onConfirm={confirm}
            extra={
                <>
                    <p className="qr-help">Last seen {seenWhen(device)}.</p>
                    {said !== null && (
                        <p className="qr-help" role="alert">
                            {said}
                        </p>
                    )}
                </>
            }
        />
    );
}

/* `asked` is the device as it was when Make main was pressed; the words use the list as it is now,
 * for its numbers follow the ids and its last-seen moves (SETTINGS-741), and the copy only when the
 * list no longer holds the device */
function Offer(props: {
    asked: PairedDeviceView;
    devices: readonly PairedDeviceView[];
    api: Pick<PairingApi, 'remove'>;
    onDone: () => void;
}) {
    const old = listedDevice(props.devices, props.asked.id) ?? props.asked;
    const [armed, setArmed] = useState(false);
    useEffect(() => {
        const timer = window.setTimeout(() => setArmed(true), OFFER_ARMS_MS);
        return () => window.clearTimeout(timer);
    }, []);
    return (
        <SettingsPopup
            title="Remove the old main device?"
            goes={removeGoes(old)}
            stays="Every other paired device stays paired."
            confirm="Remove"
            kind="danger"
            busy={!armed}
            onCancel={props.onDone}
            onConfirm={() => {
                props.api.remove(old.id);
                props.onDone();
            }}
        />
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
    if (flow.kind === 'idle') return null;
    if (flow.kind === 'offer')
        return (
            <Offer
                key="offer"
                asked={flow.old}
                devices={devices}
                api={api}
                onDone={() => setFlow(IDLE)}
            />
        );
    const { id } = flow;
    const device = devices.find(d => d.id === id);
    if (device === undefined) return null;
    return (
        <Question
            key={`ask-${id}`}
            device={device}
            old={devices.find(d => d.main)}
            pcIsMain={props.pcIsMain}
            api={api}
            setFlow={setFlow}
        />
    );
}
