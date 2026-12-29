import type { PairedDeviceView } from '@gameslate/sdk';

/** The devices as the list shows them (SETTINGS-741): a second device the PC named "Mac · Safari"
 * reads "Mac · Safari 2", a third "Mac · Safari 3", in the order listed. A number that another
 * device already has as its whole name is skipped, so no two rows read alike. */
export function numberedDevices(devices: readonly PairedDeviceView[]): PairedDeviceView[] {
    const taken = new Set(devices.map(d => d.name));
    const seen = new Map<string, number>();
    return devices.map(d => {
        const count = (seen.get(d.name) ?? 0) + 1;
        seen.set(d.name, count);
        if (count === 1) return d;
        let n = count;
        while (taken.has(`${d.name} ${n}`)) n++;
        const name = `${d.name} ${n}`;
        taken.add(name);
        return { ...d, name };
    });
}
