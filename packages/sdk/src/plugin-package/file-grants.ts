import { declaredFiles, patternsReachAnySubfolder } from './files.js';
import type { PluginManifest } from './manifest-schema.js';
import type { PluginPermission } from './permissions-schema.js';
import type { FileGrant, FileLine } from './file-grants-schema.js';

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

/** The sentence above the lines (FILES-06). */
export const FILE_LINES_INTRO = 'Read, to build maps, from these folders:';

/** One permission per grant, for screens that list permissions one a line (an update's
 * "wants", a Mabel update's asks, FILES-10), keyed by the grant. */
export const FILE_GRANT_KEY_PREFIX = 'files:';

export function fileGrantPermissions(grants: readonly FileGrant[]): PluginPermission[] {
    return grants.map(g => {
        const slash = g.pattern.indexOf('/');
        const where = slash < 0 ? g.folder : `${g.folder}/${g.pattern.slice(0, slash)}`;
        return {
            key: `${FILE_GRANT_KEY_PREFIX}${fileGrantKey(g)}`,
            label: `Read ${patternWords(g.pattern.slice(slash + 1))} in ${where} to build maps`,
        };
    });
}
