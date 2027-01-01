/*
 * Whether plugins follow a Mabel that updated itself (docs/specs/windows.md, WINDOWS-31; PLUGINS-98,
 * 101, and the lead's decision of 2027-01-01 on #1434). Nothing here touches Windows.
 */
import { isOlder } from './windows-path-judge.mjs';

/** The key an ask for this file reading carries, as Mabel makes it. */
export const fileAskKey = ({ folder, pattern, folderNames }) =>
    `files:${JSON.stringify(folderNames === undefined ? [folder, pattern] : [folder, pattern, folderNames])}`;

/**
 * What the first check after the update should have done: a plugin whose pin in this Mabel's own list
 * is newer, and asks for nothing new, is at that pin, and no plugin is past it. `before` and `after`
 * are the plugins as Mabel lists them, `reads` the keys of the files the version in use lists, `pins` the list's versions by id.
 */
export function firstCheck({ before, after, pins }) {
    const found = { arrived: [], stayed: [], wrong: [], newAsks: [], oldFiles: [], newerWaits: [] };
    for (const held of before) {
        const pin = pins[held.id];
        const now = after.find(plugin => plugin.id === held.id);
        if (!now || !pin) {
            found.wrong.push(`${held.id} is gone, or this Mabel's list doesn't hold it`);
            continue;
        }
        const highest = isOlder(held.version, pin) ? pin : held.version;
        if (isOlder(highest, now.version))
            found.wrong.push(`${held.id} went to ${now.version}, past ${highest}, without its day`);
        if (now.waiting && isOlder(pin, now.waiting.version))
            found.newerWaits.push(`${held.id} ${now.waiting.version}`);
        if (highest === held.version) continue;
        const told = `${held.id} ${held.version} -> ${pin}, is ${now.version}`;
        const fresh = now.pinAsks.filter(ask => !now.reads.includes(ask.key));
        const old = now.pinAsks.length - fresh.length;
        if (fresh.length > 0)
            found.newAsks.push(
                `${told}: asks ${fresh.map(ask => ask.label).join('; ')}; and ${old} files the version in use lists too`,
            );
        else if (old > 0)
            found.oldFiles.push(`${told}: asks only for ${old} files the version in use lists too`);
        else if (now.version === pin) found.arrived.push(told);
        else found.stayed.push(told);
    }
    return found;
}

/** The plugins that must have moved once a check a day on named the same zip again. */
export const dueAfterADay = plugins =>
    plugins
        .filter(plugin => plugin.waiting?.automatic)
        .map(plugin => ({ id: plugin.id, version: plugin.waiting.version }));

const movedBack = (time, byMs) => (typeof time === 'number' && time > 0 ? time - byMs : time);

/** Mabel's saved times as they would be had the computer been off for `byMs`: when each waiting zip
 * was first seen, and when the last check ended. */
export function asIfOff({ installed, checks }, byMs) {
    return {
        installed: {
            ...installed,
            plugins: Object.fromEntries(
                Object.entries(installed.plugins).map(([id, plugin]) => [
                    id,
                    plugin.pending
                        ? {
                              ...plugin,
                              pending: {
                                  ...plugin.pending,
                                  firstSeenAt: movedBack(plugin.pending.firstSeenAt, byMs),
                              },
                          }
                        : plugin,
                ]),
            ),
        },
        checks: {
            ...checks,
            lastCheckAt: movedBack(checks.lastCheckAt, byMs),
            lastSuccessAt: movedBack(checks.lastSuccessAt, byMs),
        },
    };
}
