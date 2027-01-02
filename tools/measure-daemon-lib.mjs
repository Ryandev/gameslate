/* The pure parts of tools/measure-daemon.mjs: reading `ps`, and the table a run prints. */

const MB = 1024 * 1024;

/** `ps`'s cumulative CPU time (`[[dd-]hh:]mm:ss[.ff]` on Linux, `m:ss.ff` on macOS) in seconds. */
export function parseCpuTime(text) {
    const match = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/.exec(text.trim());
    if (match === null) throw new Error(`not a ps CPU time: "${text}"`);
    const [, days, hours, minutes, seconds] = match;
    return (
        Number(days ?? 0) * 86400 +
        Number(hours ?? 0) * 3600 +
        Number(minutes) * 60 +
        Number(seconds)
    );
}

/** One line of `ps -o rss=,vsz=,time= -p <pid>`: sizes in KiB as `ps` prints them. */
export function parsePsLine(text) {
    const fields = text.trim().split(/\s+/);
    if (fields.length !== 3) throw new Error(`expected 3 fields from ps, got "${text.trim()}"`);
    const [rss, vsz, time] = fields;
    return { rssKb: Number(rss), vszKb: Number(vsz), cpuS: parseCpuTime(time) };
}

const mb = bytes => (bytes / MB).toFixed(1);

const NOT_MEASURED = 'n/a (not measured on this OS)';

function smapsKb(text, key) {
    const match = new RegExp(`^${key}:\\s+(\\d+) kB$`, 'm').exec(text);
    return match === null ? undefined : Number(match[1]);
}

/**
 * `/proc/<pid>/smaps_rollup` (Linux): the process's OWN memory is Private_Clean + Private_Dirty,
 * the pages no other process shares (what the 100 MB target counts). Rss and Pss come with it.
 */
export function parseSmapsRollup(text) {
    const privateCleanKb = smapsKb(text, 'Private_Clean');
    const privateDirtyKb = smapsKb(text, 'Private_Dirty');
    if (privateCleanKb === undefined) throw new Error('no Private_Clean line in smaps_rollup');
    if (privateDirtyKb === undefined) throw new Error('no Private_Dirty line in smaps_rollup');
    const rssKb = smapsKb(text, 'Rss');
    const pssKb = smapsKb(text, 'Pss');
    if (rssKb === undefined || pssKb === undefined)
        throw new Error('no Rss or Pss line in smaps_rollup');
    return { rssKb, pssKb, privateCleanKb, privateDirtyKb, ownKb: privateCleanKb + privateDirtyKb };
}

/** The node flags the measured daemon ran with, for a run's header. */
export function nodeArgsLine(args) {
    return `node args: ${args.length === 0 ? '(none)' : args.join(' ')}`;
}

/** V8's heap by space: one row per sample, a size and a used column (MB) per space.
 * A sample's `spaces` is `[{ name, size, used }]` in bytes. */
export function heapSpaceTable(samples) {
    const names = (samples[0]?.spaces ?? []).map(space => space.name);
    const head = ['sample', ...names.flatMap(name => [`${name} size`, `${name} used`])];
    const rows = samples.map(s => [
        s.label,
        ...names.flatMap(name => {
            const space = s.spaces?.find(candidate => candidate.name === name);
            if (space === undefined) throw new Error(`sample ${s.label} lacks heap space ${name}`);
            return [mb(space.size), mb(space.used)];
        }),
    ]);
    return [head, head.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');
}

/** The markdown table of a run: one row per sample, in MB and seconds. A sample is
 * `{ label, atS, psRssKb, ownKb (null where not measured), memory: { rss, heapTotal, heapUsed,
 * external, arrayBuffers }, cpu }`. */
export function summaryTable(samples) {
    const head = [
        'sample',
        'at (s)',
        'RSS ps (MB)',
        'RSS node (MB)',
        'own memory (MB)',
        'heapUsed',
        'heapTotal',
        'external',
        'arrayBuffers',
        'CPU (s)',
    ];
    const rows = samples.map(s => [
        s.label,
        String(Math.round(s.atS)),
        mb(s.psRssKb * 1024),
        mb(s.memory.rss),
        s.ownKb === null ? NOT_MEASURED : mb(s.ownKb * 1024),
        mb(s.memory.heapUsed),
        mb(s.memory.heapTotal),
        mb(s.memory.external),
        mb(s.memory.arrayBuffers),
        ((s.cpu.user + s.cpu.system) / 1e6).toFixed(1),
    ]);
    return [head, head.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');
}

/** What a run's samples came to: the first and last sample's RSS, and the growth between them
 * per hour of the run (null for a run of under a minute: a rate from seconds says nothing). */
export function growth(samples) {
    const first = samples[0];
    const last = samples[samples.length - 1];
    if (first === undefined || last === undefined) throw new Error('no samples to summarise');
    const spanS = last.atS - first.atS;
    const deltaMb = (last.memory.rss - first.memory.rss) / MB;
    return {
        firstRssMb: Number(mb(first.memory.rss)),
        lastRssMb: Number(mb(last.memory.rss)),
        deltaMb: Number(deltaMb.toFixed(1)),
        perHourMb: spanS < 60 ? null : Number(((deltaMb * 3600) / spanS).toFixed(1)),
    };
}

/* `GIT_*` too (DEMO-95): a hook's `GIT_DIR` and `GIT_INDEX_FILE` would point a daemon's git calls at the caller's repo */
const DROPPED = ['MABEL_', 'XDG_', 'GIT_'];

/**
 * The environment of the measured daemon: nothing of the caller's `MABEL_*`, `XDG_*` or `GIT_*`, and every
 * folder it could read or write under the throwaway `home` (on Windows too: its home is `USERPROFILE`, and its
 * app data `APPDATA` and `LOCALAPPDATA`), so the player's own folders (pairing included) are never opened;
 * then the tool's own `MABEL_*` on top (PACKSHOW-15, 23).
 */
export function measuredEnv(callers, home, own) {
    const kept = Object.fromEntries(
        Object.entries(callers).filter(([k]) => !DROPPED.some(prefix => k.startsWith(prefix))),
    );
    return {
        ...kept,
        HOME: home,
        USERPROFILE: home,
        APPDATA: `${home}/AppData/Roaming`,
        LOCALAPPDATA: `${home}/AppData/Local`,
        XDG_CONFIG_HOME: `${home}/.config`,
        XDG_DATA_HOME: `${home}/.local/share`,
        XDG_CACHE_HOME: `${home}/.cache`,
        MABEL_INSTALLED_DIR: `${home}/installed`,
        MABEL_LOCAL_ASSETS_DIR: `${home}/local-assets`,
        ...own,
    };
}
