/*
 * Problem records (docs/specs/reports.md): what the core writes down when a plugin, the daemon,
 * the page or the game reader fails, and what a problem report may say about it. A record is made
 * by the core where it caught the failure and holds no text: kinds and reasons are enums, ids
 * match their patterns, positions are bounded integers (REPORTS-07). A plugin's message or stack
 * string, a path or an address has no field to go in.
 */

/** How a plugin's live code failed, as the core saw it, never as the error said (REPORTS-10). */
export const PLUGIN_FAULT_KINDS = [
    'threw',
    'over-time',
    'over-memory',
    'stack-overflow',
    'over-read-budget',
    'refused-hook-call',
    'invalid-state',
    'invalid-views',
    'unparseable-output',
    'oversized-output',
] as const;

/** The live sandbox's host functions, by `<global>.<name>`: the hooks a refusal can name. */
export const HOST_HOOKS = [
    '__gsHost.read',
    '__gsHost.isValidRange',
    '__gsHost.resolveSymbol',
    '__gsHost.refreshMappings',
    '__gsHost.scan',
    '__gsHost.readMany',
    '__gsHost.findMono',
    '__gsHost.log',
    '__gsWasm.call',
    '__gsWasm.read',
    '__gsWasm.write',
    '__gsWasm.memoryBytes',
] as const;

/* The most lines a plugin's frame may name: the biggest bundle today has about 30,000, and a
 * plugin chooses its line, so the bound is the bits it can carry (REPORTS-08). */
export const MAX_PLUGIN_LINE = 65_535;

/** Why the game named for RetroArch's network commands couldn't be read (REPORTS-19). */
export const READER_REASONS = [
    'no-plugin',
    'unreadable-file',
    'unverified-build',
    'image-refused',
    'not-over-netcmd',
    'memory-not-found',
    'attach-failed',
] as const;

/** The most characters of a plugin's own words the PC's page shows (REPORTS-26). */
export const MAX_PLUGIN_SAID_CHARS = 300;

/**
 * A plugin's own words (its error's message) as the PC's own page may show them (REPORTS-26):
 * white space runs made one space, control and formatting characters (bidirectional overrides,
 * zero-width joiners), blank Hangul fillers and lone surrogates removed, a run of combining marks
 * cut to its first, at most MAX_PLUGIN_SAID_CHARS characters with "…" ending a longer
 * one. Null when nothing is left. The text stays hostile: it is shown as plain text only, and
 * never goes in a record or a report.
 */
export function plainPluginText(text: string): string | null {
    /* line breaks and tabs are space first, so stripping control characters joins no words */
    const flat = text
        .replace(/\s+/gu, ' ')
        .replace(/[\p{Cc}\p{Cf}\p{Cs}\u115F\u1160\u3164\uFFA0]/gu, '')
        /* one combining mark a letter: stacked ones draw over the rows around the line */
        .replace(/(\p{M})\p{M}+/gu, '$1')
        .replace(/ {2,}/g, ' ');
    const chars = Array.from(flat.trim());
    if (chars.length === 0) return null;
    if (chars.length <= MAX_PLUGIN_SAID_CHARS) return chars.join('');
    return `${chars
        .slice(0, MAX_PLUGIN_SAID_CHARS - 1)
        .join('')
        .trimEnd()}…`;
}

/* a key the schema names: an object's own property, a plain identifier */
export const NAMED_KEY = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
