import { deviceLabel, type PairedDeviceView } from '@mabelguide/sdk';

/** A device as the list and its questions name it. */
export type ListedDevice = PairedDeviceView & {
    /** the row's own name: the typed one, else the PC's guess, numbered when two read alike */
    title: string;
    /** the name in a sentence: a typed one with the guess beside it (PAIRING-139) */
    label: string;
};

/** The devices as the list shows them (SETTINGS-741): a second device the PC named "Mac · Safari"
 * reads "Mac · Safari 2", a third "Mac · Safari 3", and two given one name alike. The numbers go in
 * the order of the devices' ids, not of the list, which is drawn by last seen and reorders as
 * devices reconnect: a device keeps its number. A number that another device already has as its
 * whole name is skipped, so no two rows read alike. The list comes back in the order it came. */
export function listedDevices(devices: readonly PairedDeviceView[]): ListedDevice[] {
    const plain = (d: PairedDeviceView) => d.givenName ?? d.name;
    const taken = new Set(devices.map(plain));
    const seen = new Map<string, number>();
    const titles = new Map<string, string>();
    const byId = [...devices].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const d of byId) {
        const name = plain(d);
        const count = (seen.get(name) ?? 0) + 1;
        seen.set(name, count);
        if (count === 1) continue;
        let n = count;
        while (taken.has(`${name} ${n}`)) n++;
        const title = `${name} ${n}`;
        taken.add(title);
        titles.set(d.id, title);
    }
    return devices.map(d => {
        const title = titles.get(d.id) ?? plain(d);
        const label = d.givenName === undefined ? title : deviceLabel({ ...d, givenName: title });
        return { ...d, title, label };
    });
}

/** The device with this id in the list as it is now, or undefined when the list no longer holds
 * it. A popup that outlives a re-read looks its device up here, so it never names it with a copy
 * taken before the list reordered. */
export const listedDevice = (
    devices: readonly ListedDevice[],
    id: string,
): ListedDevice | undefined => devices.find(d => d.id === id);
