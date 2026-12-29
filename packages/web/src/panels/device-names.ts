import type { PairedDeviceView } from '@gameslate/sdk';

/** The devices as the list shows them (SETTINGS-741): a second device the PC named "Mac · Safari"
 * reads "Mac · Safari 2", a third "Mac · Safari 3". The numbers go in the order of the devices'
 * ids, not of the list, which is drawn by last seen and reorders as devices reconnect: a device
 * keeps its number. A number that another device already has as its whole name is skipped, so no
 * two rows read alike. The list comes back in the order it came. */
export function numberedDevices(devices: readonly PairedDeviceView[]): PairedDeviceView[] {
    const taken = new Set(devices.map(d => d.name));
    const seen = new Map<string, number>();
    const names = new Map<string, string>();
    const byId = [...devices].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const d of byId) {
        const count = (seen.get(d.name) ?? 0) + 1;
        seen.set(d.name, count);
        if (count === 1) continue;
        let n = count;
        while (taken.has(`${d.name} ${n}`)) n++;
        const name = `${d.name} ${n}`;
        taken.add(name);
        names.set(d.id, name);
    }
    return devices.map(d => {
        const name = names.get(d.id);
        return name === undefined ? d : { ...d, name };
    });
}

/** The device with this id in the list as it is now, or undefined when the list no longer holds
 * it. A popup that outlives a re-read looks its device up here, so it never names it with a copy
 * taken before the list reordered. */
export const listedDevice = (
    devices: readonly PairedDeviceView[],
    id: string,
): PairedDeviceView | undefined => devices.find(d => d.id === id);

/** The name the list gives the device with this id, or undefined when it no longer holds it. */
export const nameOfDevice = (
    devices: readonly PairedDeviceView[],
    id: string,
): string | undefined => listedDevice(devices, id)?.name;
