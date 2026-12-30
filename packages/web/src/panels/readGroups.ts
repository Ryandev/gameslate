import {
    ANY_SUBFOLDER,
    readPlaces,
    takesAnyType,
    type PluginFiles,
    type ReadPlace,
} from '@mabelguide/sdk';

/*
 * What a plugin reads, as a page draws it (docs/specs/plugin-files.md, FILES-34 to 38): the kinds of
 * file, then the folders they are read from. One rule over the PC's places and fixed words, so
 * nothing is left out and no folder gets words of its own. Pure, so the rules are tested alone.
 */

/** One bullet. */
export interface ReadRow {
    /** the folder as the PC names it, a subfolder included; what stands behind a `~` is drawn by
     * `fullPath` */
    path: string;
    /** "Each folder inside <path>" (FILES-35) */
    each: boolean;
    /** the folder its permission is for (SETTINGS-858); null for a bullet that stands for several */
    folder: string | null;
    /** what the PC says; undefined when it says nothing (FILES-37) */
    here: boolean | undefined;
    /** why no map is built from it, though it is here (FILES-39) */
    unused?: ReadPlace['unused'];
    /** the player's answers keep it from being read (FILES-41) */
    blocked?: ReadPlace['blocked'];
    /** a folder inside it is switched off, and isn't read (FILES-43) */
    offInside?: true;
}

export type ReadGroup =
    | { kind: 'files'; words: string; rows: ReadRow[] }
    /** the folders and files of `as`, in other places too (FILES-36) */
    | { kind: 'same'; as: string; rows: ReadRow[] };

/** The places of a plugin's files; from its grants, unmarked, for a PC that doesn't send them. */
export const placesOf = (files: PluginFiles): readonly ReadPlace[] =>
    files.places ?? readPlaces(files.grants);

const isKind = (name: string) => /^\*\.[^*]+$/.test(name);

const listed = (parts: readonly string[]): string =>
    parts.length < 2
        ? parts.join('')
        : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1] ?? ''}`;

/** Some file patterns in words, each of them said, those that take files of any type first: "every
 * file", "files named like x*", ".iso and .img files", a name as it is, "files named like x*y"
 * (FILES-34). */
export function filesInWords(names: readonly string[]): string {
    const kinds = names.filter(isKind).map(n => n.slice(1));
    const wide = names.filter(n => n !== '*' && takesAnyType(n));
    const others = names.filter(n => !takesAnyType(n) && !isKind(n));
    const alike = (name: string) => `files named like ${name}`;
    return listed([
        ...(names.includes('*') ? ['every file'] : []),
        ...wide.map(alike),
        ...(kinds.length > 0 ? [`${listed(kinds)} files`] : []),
        ...others.filter(n => !n.includes('*')),
        ...others.filter(n => n.includes('*')).map(alike),
    ]);
}

/** A folder in full: the PC's home folder in place of the `~`, as its system writes a path. A PC that
 * doesn't name its home folder leaves the `~` (FILES-38). */
export function fullPath(path: string, home: string | undefined): string {
    if (home === undefined || !(path === '~' || path.startsWith('~/'))) return path;
    const whole = `${home}${path.slice(1)}`;
    return /^[A-Za-z]:|^\\\\/.test(home) ? whole.replaceAll('/', '\\') : whole;
}

const pathOf = (p: ReadPlace): string => {
    const folder = p.shown ?? p.folder;
    return p.sub === null || p.sub === ANY_SUBFOLDER ? folder : `${folder}/${p.sub}`;
};

const rowOf = (p: ReadPlace): ReadRow => ({
    path: pathOf(p),
    each: p.sub === ANY_SUBFOLDER,
    folder: p.folder,
    here: p.here,
    ...(p.unused === undefined ? {} : { unused: p.unused }),
    ...(p.blocked === undefined ? {} : { blocked: p.blocked }),
    ...(p.offInside ? { offInside: p.offInside } : {}),
});

/* the folder a manifest's folder is in, and its own name there; null for one with none */
function inParent(place: ReadPlace): { parent: string; name: string } | null {
    if (place.shown !== undefined) return null;
    const slash = place.folder.lastIndexOf('/');
    return slash < 0
        ? null
        : { parent: place.folder.slice(0, slash), name: place.folder.slice(slash + 1) };
}

/* the set of folders in one parent, as text two equal sets share; null when it is not a set of
 * several folders read for different files, which is what makes it worth saying once (FILES-36) */
function setKey(children: readonly { name: string; place: ReadPlace }[]): string | null {
    const reads = new Map<string, string[]>();
    for (const { name, place } of children)
        reads.set(name, [
            ...(reads.get(name) ?? []),
            JSON.stringify([place.sub, [...place.files].sort()]),
        ]);
    const each = [...reads].map(([name, of]) => ({ name, of: of.sort().join() }));
    if (each.length < 2 || new Set(each.map(e => e.of)).size < 2) return null;
    return JSON.stringify(each.sort((a, b) => (a.name < b.name ? -1 : 1)));
}

interface SameSet {
    /** the parent whose folders are written out, which the others are said to be like */
    as: string;
    /** the parents said once, none of whose folders the PC found */
    others: { parent: string; places: ReadPlace[] }[];
}

/* the sets named in several places (FILES-36). A place with a folder found, one that must be shown by
 * itself (it has a switch) or one switched off, which its bullet says, is written out; the first is,
 * when no other is. */
function sameSets(places: readonly ReadPlace[], byItself: (p: ReadPlace) => boolean): SameSet[] {
    const byParent = new Map<string, { name: string; place: ReadPlace }[]>();
    for (const place of places) {
        const at = inParent(place);
        if (at)
            byParent.set(at.parent, [...(byParent.get(at.parent) ?? []), { name: at.name, place }]);
    }
    const bySet = new Map<string, { parent: string; places: ReadPlace[] }[]>();
    for (const [parent, children] of byParent) {
        const key = setKey(children);
        if (key !== null)
            bySet.set(key, [
                ...(bySet.get(key) ?? []),
                { parent, places: children.map(c => c.place) },
            ]);
    }
    return [...bySet.values()].flatMap(sets => {
        const [first] = sets;
        if (!first || sets.length < 2) return [];
        const written = sets.filter(s =>
            s.places.some(p => p.here === true || p.blocked === 'folder' || byItself(p)),
        );
        const full = written.length > 0 ? written : [first];
        const others = sets.filter(s => !full.includes(s));
        return others.length > 0 ? [{ as: (full[0] ?? first).parent, others }] : [];
    });
}

/* a folder read by its own name and through the one around it is one bullet, its own: whose switch
 * decides whether it is read (FILES-43, 44) */
const oncePerPath = (rows: readonly ReadRow[]): ReadRow[] =>
    rows.filter(
        row =>
            row.each ||
            row.folder === row.path ||
            !rows.some(own => !own.each && own.folder === own.path && own.path === row.path),
    );

/* found, then found but unused, then unknown, then not found; those of `top` before all */
function hereRank(row: ReadRow): number {
    if (row.here === true) return row.unused === undefined ? 0 : 1;
    return row.here === undefined ? 2 : 3;
}

/* how wide what is read is: every file, then files of any type by their name, then the rest by its
 * folders. A wide permission is never below a narrow one (FILES-34). */
function wideRank(names: readonly string[]): number | null {
    if (names.includes('*')) return -3;
    return names.some(takesAnyType) ? -2 : null;
}

/** Whether a yes to these folders reads one that isn't on the PC as soon as it appears: one the PC says
 * is missing, that the player's answers don't keep from being read, and that isn't in a folder nothing
 * is read from (FILES-41). */
export const laterRead = (places: readonly ReadPlace[]): boolean =>
    places.some(p => p.here === false && p.blocked === undefined && p.unused === undefined);

/** The groups a page draws. `byItself`: a folder that must have a bullet of its own, since a switch
 * is on it. `top`: which folders come first (the one the game was found in), else those `byItself`. */
export function readGroups(
    places: readonly ReadPlace[],
    on: { byItself?: (folder: string) => boolean; top?: (folder: string) => boolean } = {},
): ReadGroup[] {
    const { byItself = () => false, top = byItself } = on;
    const same = sameSets(places, p => byItself(p.folder) || top(p.folder));
    const once = new Set(same.flatMap(s => s.others.flatMap(o => o.places)));
    /* each file pattern with every folder it is read from; those with the same folders are one group */
    const byName = new Map<string, ReadPlace[]>();
    for (const place of places)
        if (!once.has(place))
            for (const name of place.files) byName.set(name, [...(byName.get(name) ?? []), place]);
    const groups = new Map<string, { names: string[]; places: ReadPlace[] }>();
    for (const [name, at] of byName) {
        const key = JSON.stringify(at.map(p => [p.folder, p.sub]));
        const had = groups.get(key);
        if (had) had.names.push(name);
        else groups.set(key, { names: [name], places: at });
    }
    const rank = (row: ReadRow) => (row.folder !== null && top(row.folder) ? -1 : hereRank(row));
    const files = [...groups.values()].map(({ names, places: at }) => {
        const rows = oncePerPath(at.map(rowOf)).sort((a, b) => rank(a) - rank(b));
        const best = Math.min(...rows.map(rank));
        return {
            rank: wideRank(names) ?? best,
            group: { kind: 'files' as const, words: filesInWords(names), rows },
        };
    });
    return [
        ...files.sort((a, b) => a.rank - b.rank).map(f => f.group),
        ...same.map(s => ({
            kind: 'same' as const,
            as: s.as,
            rows: s.others.map(o => ({
                path: o.parent,
                each: false,
                folder: null,
                /* none is found here, or it would be written out; said only when the PC said it of all */
                here: o.places.every(p => p.here === false) ? false : undefined,
            })),
        })),
    ];
}
