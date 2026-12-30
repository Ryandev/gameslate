/* Your devices, on the PC's own page and the primary device's (docs/specs/settings.md, SETTINGS-740
 * to 742, 844): the rows, and the questions Remove and Make primary ask first. */
import { useState } from 'react';
import type { PairedDeviceView } from '@mabelguide/sdk';
import type { ManagingView, PairingApi } from '../hooks/usePairing.js';
import { DeviceRow, ThisPcRow } from './DeviceRow.js';
import { listedDevices } from './device-names.js';
import { IDLE, MakeMainDialog, type MakeMainFlow } from './MakeMainDialog.js';
import { RemoveDeviceDialog } from './RemoveDeviceDialog.js';

const TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' };

/** "Connected now", "Last seen today, 18:18", "yesterday, 18:18", else the date and the time. */
export function lastSeenWords(d: Pick<PairedDeviceView, 'connected' | 'lastSeen'>, now: Date) {
    if (d.connected) return 'Connected now';
    const at = new Date(d.lastSeen);
    const time = at.toLocaleTimeString(undefined, TIME);
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (at.toDateString() === now.toDateString()) return `Last seen today, ${time}`;
    if (at.toDateString() === yesterday.toDateString()) return `Last seen yesterday, ${time}`;
    return `Last seen ${at.toLocaleDateString(undefined, { dateStyle: 'medium' })}, ${time}`;
}

export function DeviceList(props: { view: ManagingView; api: PairingApi }) {
    const { view, api } = props;
    const devices = listedDevices(view.devices);
    const [flow, setFlow] = useState<MakeMainFlow>(IDLE);
    const [removing, setRemoving] = useState<string | null>(null);
    const removed = devices.find(d => d.id === removing);
    const pcIsMain = view.asker === 'pc' && view.main === 'pc';
    if (devices.length === 0 && !pcIsMain) return null;
    const now = new Date();
    return (
        <section className="settings-group">
            <h2 className="settings-group-title" id="your-devices">
                Your devices
            </h2>
            <ul className="settings-list" aria-labelledby="your-devices">
                {pcIsMain && <ThisPcRow />}
                {devices.map(d => (
                    <DeviceRow
                        key={d.id}
                        device={{ ...d, seen: lastSeenWords(d, now) }}
                        onRename={name => api.rename(d.id, name)}
                        onMakeMain={
                            view.asker === 'pc' && !d.main
                                ? () => setFlow({ kind: 'asking', id: d.id })
                                : null
                        }
                        onRemove={d.main ? null : () => setRemoving(d.id)}
                    />
                ))}
            </ul>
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
                pcIsMain={pcIsMain}
                api={api}
                setFlow={setFlow}
            />
        </section>
    );
}
