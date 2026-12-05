import { z } from 'zod';
import { findZipEntry, readZipEntries } from './bk2.js';
import { storedZip } from './m64-bk2.js';

/*
 * A movie's N64 sync settings (`SyncSettings.json`, BizHawk's N64SyncSettings), and a copy that
 * changes them for BizHawk 2.x.
 * - VideoPlugin: Rice 0, Glide 1, GlideMk2 2, Jabo 3, GLideN64 4, Angrylion 5. 2.x dropped Jabo:
 *   a movie asking for it stops at a dialog before the script starts.
 * - Core: pure interpreter 0, interpreter 1, dynarec 2. On Windows 11 24H2 the old dynarec sits
 *   at frame 0 (Banjo-Kazooie's 3260M, Pokémon Stadium's 5014S).
 * Neither changes the game's inputs, so a copy can keep sync, but isn't sure to: 3260M held it
 * on the interpreter and GLideN64 to about frame 312000 of 431515 (docs/emulator-driving.md).
 */

const SYNC_SETTINGS = 'SyncSettings.json';
const JABO = 3;
export const VIDEO_PLUGINS = { gliden64: 4, angrylion: 5 } as const;
export const CPU_CORES = { interpreter: 1, dynarec: 2 } as const;
const n64SyncSettings = z.object({
    VideoPlugin: z.number().int().min(0),
    Core: z.number().int().min(0),
});
const syncSettings = z.object({ o: n64SyncSettings });
type SettingName = 'VideoPlugin' | 'Core';

/* a copy replaces the one setting in the text, so nothing else in the file changes */
const settingPattern = (name: SettingName) => new RegExp(`"${name}"\\s*:\\s*\\d+`, 'g');

function choose(flag: string, table: Readonly<Record<string, number>>, name: string): number {
    const value = Object.hasOwn(table, name) ? table[name] : undefined;
    if (value === undefined)
        throw new Error(`--${flag} ${name}: ${Object.keys(table).join(' or ')}`);
    return value;
}

function settingsText(movie: Buffer): string | undefined {
    const settings = findZipEntry(movie, SYNC_SETTINGS);
    if (!settings) return undefined;
    const text = settings.toString('utf8');
    for (const name of ['VideoPlugin', 'Core'] as const) {
        const named = text.match(settingPattern(name))?.length ?? 0;
        if (named !== 1)
            throw new Error(`the movie's ${SYNC_SETTINGS} names ${name} ${named} times`);
    }
    return text;
}

/** The movie's video plugin and CPU core, or undefined when it keeps no sync settings (BizHawk then uses its own). */
export function movieSyncSettings(
    movie: Buffer,
): { VideoPlugin: number; Core: number } | undefined {
    const text = settingsText(movie);
    return text === undefined ? undefined : syncSettings.parse(JSON.parse(text)).o;
}

/**
 * The movie as BizHawk 2.x can play it: undefined when it plays as it is, a copy with the
 * `video` plugin and `cpu` core given, and a refusal naming the fix for a Jabo movie without
 * `video`.
 */
export function movieForBizhawk(
    movie: Buffer,
    asked: { video?: string | undefined; cpu?: string | undefined },
): Buffer | undefined {
    const wanted: Array<[SettingName, number]> = [];
    if (asked.video !== undefined)
        wanted.push(['VideoPlugin', choose('video', VIDEO_PLUGINS, asked.video)]);
    if (asked.cpu !== undefined) wanted.push(['Core', choose('cpu', CPU_CORES, asked.cpu)]);
    const current = movieSyncSettings(movie);
    if (asked.video === undefined && current?.VideoPlugin === JABO)
        throw new Error(
            "the movie asks for Jabo (VideoPlugin 3), which BizHawk 2.x doesn't have: it would stop at a dialog. Pass --video gliden64 (or angrylion) to replay a copy using that",
        );
    if (wanted.length === 0) return undefined;
    if (current === undefined) {
        const flags = [asked.video && '--video', asked.cpu && '--cpu']
            .filter(Boolean)
            .join(' and ');
        throw new Error(`the movie has no ${SYNC_SETTINGS} for ${flags} to change`);
    }
    const changes = wanted.filter(([name, value]) => current[name] !== value);
    if (changes.length === 0) return undefined;
    const rewrite = (text: string) =>
        changes.reduce(
            (t, [name, value]) => t.replace(settingPattern(name), `"${name}":${value}`),
            text,
        );
    const files = [...readZipEntries(movie)].map(([name, data]): [string, Buffer] =>
        name === SYNC_SETTINGS ? [name, Buffer.from(rewrite(data.toString('utf8')))] : [name, data],
    );
    return storedZip(files);
}
