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

/** The markdown table of a run: one row per sample, in MB and seconds. A sample is
 * `{ label, atS, psRssKb, psCpuS, memory: { rss, heapTotal, heapUsed, external, arrayBuffers }, cpu }`. */
export function summaryTable(samples) {
    const head = [
        'sample',
        'at (s)',
        'RSS ps (MB)',
        'RSS node (MB)',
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

/**
 * The environment of the measured daemon: nothing of the caller's `MABEL_*` or `XDG_*`, and every
 * folder it could read or write under the throwaway `home`, so the player's own folders (pairing
 * included) are never opened; then the tool's own `MABEL_*` on top.
 */
export function measuredEnv(callers, home, own) {
    const kept = Object.fromEntries(
        Object.entries(callers).filter(([k]) => !k.startsWith('MABEL_') && !k.startsWith('XDG_')),
    );
    return {
        ...kept,
        HOME: home,
        XDG_CONFIG_HOME: `${home}/.config`,
        XDG_DATA_HOME: `${home}/.local/share`,
        XDG_CACHE_HOME: `${home}/.cache`,
        MABEL_INSTALLED_DIR: `${home}/installed`,
        MABEL_LOCAL_ASSETS_DIR: `${home}/local-assets`,
        ...own,
    };
}
