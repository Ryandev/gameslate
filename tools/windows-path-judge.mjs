/*
 * What a player had before an update against what is there after it (docs/specs/windows.md,
 * WINDOWS-29). Nothing here touches Windows, so every rule is tested anywhere.
 */

const numbersOf = version => version.split('.').map(Number);

/** Whether version `later` is older than `earlier`. */
export function isOlder(later, earlier) {
    const [laterParts, earlierParts] = [numbersOf(later), numbersOf(earlier)];
    const at = laterParts.findIndex((part, index) => part !== earlierParts[index]);
    return at >= 0 && laterParts[at] < earlierParts[at];
}

/** What keeps a snapshot from being one worth comparing: each part a player can lose must be there. */
export function missingFrom(snapshot) {
    const problems = [];
    if (snapshot.plugins.length === 0) problems.push('no plugin is loaded');
    if (!snapshot.plugins.some(plugin => !plugin.live))
        problems.push('no plugin was switched off, so no setting is under test');
    if (snapshot.main !== 'pc') problems.push(`the primary device is ${snapshot.main}, not the PC`);
    if (snapshot.devices.length === 0) problems.push('no other device is paired');
    if (snapshot.phone !== 'paired') problems.push(`the phone is ${snapshot.phone}, not paired`);
    if (!snapshot.lan) problems.push('other devices may not connect');
    if (snapshot.mapsState !== 'built') problems.push(`the maps are ${snapshot.mapsState}`);
    if (Object.keys(snapshot.mapFiles).length === 0) problems.push('no map file is there');
    if (Object.keys(snapshot.donePins).length === 0) problems.push('no pin is marked done');
    return problems;
}

function pluginProblems(before, after) {
    return before.flatMap(plugin => {
        const now = after.find(other => other.id === plugin.id);
        if (!now) return [`the plugin ${plugin.id} is gone`];
        const problems = [];
        if (isOlder(now.version, plugin.version))
            problems.push(`${plugin.id} went back from ${plugin.version} to ${now.version}`);
        if (now.live !== plugin.live)
            problems.push(`${plugin.id}'s live switch was ${plugin.live}, is ${now.live}`);
        return problems;
    });
}

function mapProblems(before, after) {
    return Object.entries(before).flatMap(([file, hash]) => {
        if (after[file] === undefined) return [`the map file ${file} is gone`];
        return after[file] === hash ? [] : [`the map file ${file} changed`];
    });
}

/** Everything in `before` that `after` lacks or holds differently, in words; empty when all is kept. */
export function lostBetween(before, after) {
    const same = key =>
        JSON.stringify(before[key]) === JSON.stringify(after[key])
            ? []
            : [
                  `${key} was ${JSON.stringify(before[key])}, is ${JSON.stringify(after[key] ?? null)}`,
              ];
    return [
        ...pluginProblems(before.plugins, after.plugins),
        ...mapProblems(before.mapFiles, after.mapFiles),
        ...['main', 'devices', 'phone', 'lan', 'updatesOn', 'mapsState', 'donePins'].flatMap(same),
    ];
}

/* `failed` isn't one: a download that failed is tried again by itself */
const STUCK = ['no-key', 'state-unreadable', 'needs-yes', 'install-failed', 'put-back', 'refused'];

/** Why an update that is on its way will never arrive by itself, or null while it still may. */
export function stuckBecause(status) {
    return STUCK.includes(status.kind) ? JSON.stringify(status) : null;
}
