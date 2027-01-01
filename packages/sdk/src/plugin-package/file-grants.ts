import { z } from 'zod';
import {
    declaredFiles,
    MAX_FILE_GRANTS,
    MAX_FOLDER_CHARS,
    MAX_PATTERN_CHARS,
    patternsReachAnySubfolder,
} from './files.js';
import type { PluginManifest } from './manifest.js';
import type { PluginPermission } from './permissions.js';
import { ReadPlaceSchema } from './read-places.js';

/*
 * What a plugin reads, in Mabel's own words (FILES-06..10, docs/specs/plugin-files.md): each
 * folder its manifest names with every pattern it pairs there (a grant), and one line per folder
 * for the player. Built from the declaration alone: a location's `label` is the plugin's text and
 * never part of them.
 */

/** One folder and one pattern a manifest pairs (FILES-07): what the player accepts. */
export const FileGrantSchema = z.object({
    folder: z.string().max(MAX_FOLDER_CHARS),
    pattern: z.string().max(MAX_PATTERN_CHARS),
    /* set on a pattern whose folder part is a star, once the star reaches names with spaces and
     * brackets (FILES-27): a yes recorded without it was given for the narrower reach and is
     * asked again (FILES-29) */
    folderNames: z.literal('wide').optional(),
});
export type FileGrant = z.infer<typeof FileGrantSchema>;

/** A grant's identity: compared word for word (FILES-10), with the reach of a `*` folder part
 * (FILES-29). An unmarked grant's key is what it always was. */
export const fileGrantKey = (g: FileGrant): string =>
    JSON.stringify(
        g.folderNames === undefined ? [g.folder, g.pattern] : [g.folder, g.pattern, g.folderNames],
    );

/** Every grant some games' locations pair, once each, in manifest order. */
export function gamesFileGrants(
    games: ReadonlyArray<Pick<PluginManifest['games'][number], 'inputs'>>,
): FileGrant[] {
    const seen = new Map<string, FileGrant>();
    for (const game of games)
        for (const location of game.inputs)
            for (const folder of location.folders)
                for (const pattern of declaredFiles(location)) {
                    const grant: FileGrant = patternsReachAnySubfolder([pattern])
                        ? { folder, pattern, folderNames: 'wide' }
                        : { folder, pattern };
                    seen.set(fileGrantKey(grant), grant);
                }
    return [...seen.values()];
}

/** Every grant a manifest pairs; none without asset code, which alone reads files. */
export function pluginFileGrants(manifest: PluginManifest): FileGrant[] {
    return manifest.assets ? gamesFileGrants(manifest.games) : [];
}

/** The grants of `wanted` not among `accepted`, word for word (FILES-10). */
export function unacceptedGrants(
    wanted: readonly FileGrant[],
    accepted: readonly FileGrant[],
): FileGrant[] {
    const had = new Set(accepted.map(fileGrantKey));
    return wanted.filter(g => !had.has(fileGrantKey(g)));
}

/** One folder's line: the folder apart from the words, so a folder's text can't read as part of
 * them (FILES-06). */
export const FileLineSchema = z.object({ folder: z.string(), files: z.string() });
export type FileLine = z.infer<typeof FileLineSchema>;

/** One pattern's name part in words: `*.ext` is "every .ext file", `*` "every file", a name with
 * no `*` itself, anything else "files named like …". */
export function patternWords(name: string): string {
    if (name === '*') return 'every file';
    if (!name.includes('*')) return name;
    if (/^\*\.[^*]+$/.test(name)) return `every ${name.slice(1)} file`;
    return `files named like ${name}`;
}

/* a line's rank: every file first, then names, then the rest, so a broad grant isn't buried */
function rank(patterns: readonly string[]): number {
    if (patterns.some(p => p.endsWith('/*') || p === '*')) return 0;
    if (patterns.some(p => !p.includes('*'))) return 1;
    return 2;
}

/* "a, b; in its mods folder: c" for one folder's patterns, top-level ones first */
function folderWords(patterns: readonly string[]): string {
    const groups = new Map<string, string[]>();
    for (const p of patterns) {
        const slash = p.indexOf('/');
        const sub = slash < 0 ? '' : p.slice(0, slash);
        groups.set(sub, [...(groups.get(sub) ?? []), patternWords(p.slice(slash + 1))]);
    }
    const top = groups.get('') ?? [];
    const subs = [...groups].filter(([sub]) => sub !== '');
    return [
        ...(top.length > 0 ? [top.join(', ')] : []),
        ...subs.map(([sub, words]) =>
            sub === '*'
                ? `in each folder inside it: ${words.join(', ')}`
                : `in its ${sub} folder: ${words.join(', ')}`,
        ),
    ].join('; ');
}

/** The lines for some grants, one per folder (FILES-06). */
export function fileLines(grants: readonly FileGrant[]): FileLine[] {
    const byFolder = new Map<string, string[]>();
    for (const g of grants) byFolder.set(g.folder, [...(byFolder.get(g.folder) ?? []), g.pattern]);
    return [...byFolder]
        .map(([folder, patterns]) => ({ folder, patterns }))
        .sort((a, b) => rank(a.patterns) - rank(b.patterns))
        .map(({ folder, patterns }) => ({ folder, files: folderWords(patterns) }));
}

/** What a page shows of a plugin's files: its lines, the grants they stand for (an accept sends
 * these back, FILES-08), and whether all are accepted. */
export const PluginFilesSchema = z.object({
    lines: z.array(FileLineSchema),
    grants: z.array(FileGrantSchema),
    accepted: z.boolean(),
    /** why the player's record of allowed files can't be read (a fixed sentence), or null:
     * while set, no build starts and no yes is taken (FILES-07) */
    problem: z.string().nullable(),
    /** the same, folder by folder, each marked with whether it is on this PC (FILES-34, 37), over all
     * the plugin's games and with the folders the player agreed to: what the pages draw */
    places: z.array(ReadPlaceSchema).optional(),
});
export type PluginFiles = z.infer<typeof PluginFilesSchema>;

/** The sentence above the lines (FILES-06). */
export const FILE_LINES_INTRO = 'Read, to build maps, from these folders:';

/** One permission per grant, for screens that list permissions one a line (an update's
 * "wants", a Mabel update's asks, FILES-10), keyed by the grant. */
export const FILE_GRANT_KEY_PREFIX = 'files:';

/** The key a grant's line has on a card, the one a page sends back. */
export const fileLineKey = (g: FileGrant): string => `${FILE_GRANT_KEY_PREFIX}${fileGrantKey(g)}`;

export function fileGrantPermissions(grants: readonly FileGrant[]): PluginPermission[] {
    return grants.map(g => {
        const slash = g.pattern.indexOf('/');
        const where = slash < 0 ? g.folder : `${g.folder}/${g.pattern.slice(0, slash)}`;
        return {
            key: fileLineKey(g),
            label: `Read ${patternWords(g.pattern.slice(slash + 1))} in ${where} to build maps`,
        };
    });
}

/** What a page sends back with "Allow and update" or an install-known yes: the keys of the file
 * lines the card listed, so the yes covers those lines and no other (FILES-10, 48). Absent from
 * an older page, which counts as having listed none. */
export const FileLineKeysSchema = z
    .array(z.string().max(2 * (MAX_FOLDER_CHARS + MAX_PATTERN_CHARS) + 64))
    .max(MAX_FILE_GRANTS)
    .optional();

/** The keys of the file lines among a card's `wants`: the ones it sends back with its yes. */
export const fileLineKeys = (wants: readonly PluginPermission[]): string[] =>
    wants.filter(w => w.key.startsWith(FILE_GRANT_KEY_PREFIX)).map(w => w.key);
