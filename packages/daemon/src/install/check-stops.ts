import fs from 'node:fs';
import path from 'node:path';
import createDebug from 'debug';
import { z } from 'zod';
import { PluginIdSchema, PluginVersionSchema, Sha256Schema } from '@mabelguide/sdk';
import { replaceFile } from '../config/replace-file.js';

/*
 * The count of checks a stop of the service cut off (PLUGINLOAD-51). The mark in `installed.json` holds no hash while
 * a plugin's code is checked, because a stop in the middle of a check is no verdict on the zip; but a version whose
 * check always meets a stop would be fetched and checked at every start, with nothing said. So each check begun is
 * counted here, by plugin and hash, and a check that ends (passes, fails, or its thread fails) takes its count out:
 * what is left at the next start is a check that was cut off. The first is no verdict; the second for the same hash
 * is (`stoppedTwice`), and the start records the zip as it records one whose load stopped (PLUGINS-39).
 *
 * A file of its own, never a field of `installed.json`: that file is read strictly by every Mabel, and a Mabel
 * that doesn't know this one never opens this. Nothing but this count is read from it.
 */

const debug = createDebug('mabel:install');

export const CHECK_STOPS_FILE = 'check-stops.json';

/** The most plugins the file holds: one entry each, the newest kept. */
export const MAX_STOP_ENTRIES = 100;

/** Cut off checks of the same hash that make a verdict. */
export const STOPS_THAT_MARK = 2;

/** A file longer than this is not ours: 100 entries take about 15 KB. */
const MAX_FILE_BYTES = 64 * 1024;

const EntrySchema = z.object({
    version: PluginVersionSchema,
    sha256: Sha256Schema,
    /** checks of this hash begun and not ended */
    begun: z.number().int().min(1).max(STOPS_THAT_MARK),
});
type Entry = z.infer<typeof EntrySchema>;

const FileSchema = z.object({ checks: z.record(PluginIdSchema, EntrySchema) });

/** What is counted; a file that is missing, too large, not JSON or of another shape counts nothing. */
function readEntries(root: string): Record<string, Entry> {
    const file = path.join(root, CHECK_STOPS_FILE);
    if (!fs.existsSync(file)) return {};
    let raw: unknown;
    try {
        if (fs.statSync(file).size > MAX_FILE_BYTES) {
            debug('%s is too large: no stops counted', file);
            return {};
        }
        raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (fault) {
        /* Recovered: the count is only a count; a file that cannot be read or is not JSON counts nothing, and a
         * cut-off check is tried again as its first */
        debug(
            '%s cannot be read as JSON: no stops counted (%s)',
            file,
            fault instanceof Error ? fault.message : String(fault),
        );
        return {};
    }
    const parsed = FileSchema.safeParse(raw);
    if (!parsed.success) {
        debug('%s is of another shape: no stops counted', file);
        return {};
    }
    return parsed.data.checks;
}

function writeEntries(root: string, checks: Record<string, Entry>): void {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const file = path.join(root, CHECK_STOPS_FILE);
    const temp = `${file}.tmp`;
    const newest = Object.fromEntries(Object.entries(checks).slice(-MAX_STOP_ENTRIES));
    fs.writeFileSync(temp, `${JSON.stringify({ checks: newest })}\n`, { mode: 0o600 });
    replaceFile(temp, file);
}

/** Counts a check that is about to run the plugin's code: the second for the same hash and version is counted as two. */
export function beginCheck(
    root: string,
    check: { id: string; version: string; sha256: string },
): void {
    const { id, version, sha256 } = check;
    const { [id]: before, ...others } = readEntries(root);
    const same = before?.sha256 === sha256 && before.version === version;
    const begun = same ? Math.min(before.begun + 1, STOPS_THAT_MARK) : 1;
    writeEntries(root, { ...others, [id]: { version, sha256, begun } });
}

/** A check that came to an end, whatever it came to: its count goes. */
export function endCheck(root: string, id: string): void {
    const { [id]: counted, ...others } = readEntries(root);
    if (counted !== undefined) writeEntries(root, others);
}

/** The hash of this plugin's version whose check a stop cut off twice, or null. */
export function stoppedTwice(root: string, plugin: { id: string; version: string }): string | null {
    const entries = readEntries(root);
    const entry = Object.hasOwn(entries, plugin.id) ? entries[plugin.id] : undefined;
    return entry?.version === plugin.version && entry.begun >= STOPS_THAT_MARK
        ? entry.sha256
        : null;
}
