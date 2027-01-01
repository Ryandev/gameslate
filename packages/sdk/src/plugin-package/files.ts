import type { z } from 'zod';
import type { PluginManifest } from './manifest-schema.js';

/*
 * The files a plugin's asset code reads, as its manifest declares them (FILES-01..03,
 * docs/specs/plugin-files.md): patterns relative to the folder the player picks, a file name
 * or one folder name and a file name, with `*` the only wildcard. Pure: the daemon lists the
 * folders and hands over only what matches.
 */

/** The most patterns one input location lists (FILES-01). */
export const MAX_FILE_PATTERNS = 20;
/** The longest file name part of a pattern, and the most `*` in it (FILES-02). */
export const MAX_FILE_PATTERN_NAME = 64;
export const MAX_PATTERN_STARS = 3;
/** The longest pattern: a subfolder and a file name, each at most MAX_FILE_PATTERN_NAME. */
export const MAX_PATTERN_CHARS = 2 * MAX_FILE_PATTERN_NAME + 1;
/** The longest folder a manifest names (`~/…`), and the most folder-and-pattern pairs a whole
 * manifest makes: what the player's yes carries back and the record keeps (FILES-07, 08). */
export const MAX_FOLDER_CHARS = 200;
export const MAX_FILE_GRANTS = 500;

/* a subfolder as `subfolders` takes it: a plain name not starting with `.` */
const FOLDER_PART = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
/** The folder part that stands for any one real subfolder of the picked folder whose
 * name FILES-27 reaches (a release's name, "Sonic Adventure (USA)", as well as a plain one)
 * (FILES-24): `*` whole, never a part of a name (`d*` is refused). */
export const ANY_SUBFOLDER = '*';

/* a file name part: the same characters and `*`, not starting with `.` */
const NAME_PART = /^[A-Za-z0-9_*-][A-Za-z0-9_.*-]*$/;
/* a name Windows opens as a device whatever follows its first dot (`nul.txt`) */
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/* why one part of a pattern is a name Windows can't open as written, or null */
function windowsNameProblem(part: string): string | null {
    if (part.endsWith('.')) return 'a name ending in "." (Windows drops it)';
    if (DEVICE.test(part.split('.')[0] ?? '')) return "a device's name on Windows";
    return null;
}

/* why a pattern's subfolder isn't one plain, short name, or null */
function folderPartProblem(folder: string): string | null {
    if (folder === ANY_SUBFOLDER) return null;
    if (!FOLDER_PART.test(folder))
        return 'its folder is not a plain name (letters, digits, "_", "." and "-", not starting with ".")';
    if (folder.length > MAX_FILE_PATTERN_NAME)
        return `its folder is longer than ${MAX_FILE_PATTERN_NAME} characters`;
    return null;
}

/** Why `pattern` isn't one a manifest may declare (FILES-02), or null. */
export function filePatternProblem(pattern: string): string | null {
    const parts = pattern.split('/');
    if (parts.length > 2) return 'reaches more than one folder down';
    const [folder, name] = parts.length === 2 ? parts : [undefined, parts[0]];
    if (name === undefined || name === '') return 'names no file';
    const folderProblem = folder === undefined ? null : folderPartProblem(folder);
    if (folderProblem) return folderProblem;
    if (!NAME_PART.test(name))
        return 'its file name holds something other than letters, digits, "_", ".", "-" and "*", or starts with "."';
    if (name.length > MAX_FILE_PATTERN_NAME)
        return `its file name is longer than ${MAX_FILE_PATTERN_NAME} characters`;
    if ([...name].filter(c => c === '*').length > MAX_PATTERN_STARS)
        return `more than ${MAX_PATTERN_STARS} "*"`;
    if (name.includes('**')) return 'two "*" side by side';
    for (const part of [folder, name]) {
        const problem = part === undefined ? null : windowsNameProblem(part);
        if (problem) return problem;
    }
    return null;
}

/** Why `pattern` asks for every file of a folder (its file name holds no letter and no digit, as in
 * `*`, `*.*`, `*_*`, `Bin64/*` and the any-folder form), or null (FILES-45). `level*` and `*.pak` name a start or an end. */
export function everyFilePatternProblem(pattern: string): string | null {
    const name = pattern.slice(pattern.lastIndexOf('/') + 1);
    return !/[\p{L}\p{N}]/u.test(name)
        ? 'names no kind of file: name the files or their kinds (`*.pak`, `level*`)'
        : null;
}

/** Whether a location names neither `files` nor `extensions`, which FILES-12 reads as `*` (FILES-46). */
export const namesNoFiles = (location: Pick<DeclaresFiles, 'files' | 'extensions'>): boolean =>
    location.files === undefined && location.extensions === undefined;

/** Adds an issue for each pattern and location of `games` that asks for every file, when
 * `applies` (the manifest's `minSdk` is the one that refuses it: FILES-45, FILES-46, FILES-47). */
export function everyFileProblems(
    games: readonly { inputs: readonly DeclaresFiles[] }[],
    ctx: z.RefinementCtx,
    applies: boolean,
): void {
    if (!applies) return;
    for (const [g, game] of games.entries())
        for (const [i, input] of game.inputs.entries()) {
            if (namesNoFiles(input))
                ctx.addIssue({
                    code: 'custom',
                    message: 'a location names neither files nor extensions: list its `files`',
                    path: ['games', g, 'inputs', i],
                });
            for (const [f, pattern] of (input.files ?? []).entries()) {
                const problem = everyFilePatternProblem(pattern);
                if (problem)
                    ctx.addIssue({
                        code: 'custom',
                        message: `${pattern}: ${problem}`,
                        path: ['games', g, 'inputs', i, 'files', f],
                    });
            }
        }
}

/** A location's file declarations in either form: `files` (FILES-01), or the older
 * `subfolders` and `extensions` (FILES-12). */
export type DeclaresFiles = Pick<
    PluginManifest['games'][number]['inputs'][number],
    'files' | 'subfolders' | 'extensions'
>;

/** The patterns a location declares: its `files`, or what its `subfolders` and `extensions`
 * already say (`*.z64` at the top and `<sub>/*.z64` in each subfolder; `*` and `<sub>/*` when
 * it names no types), FILES-12. */
export function declaredFiles(location: DeclaresFiles): string[] {
    if (location.files) return [...location.files];
    const names = location.extensions?.map(e => `*${e}`) ?? ['*'];
    const folders = ['', ...(location.subfolders ?? []).map(s => `${s}/`)];
    return folders.flatMap(f => names.map(n => `${f}${n}`));
}

/** The subfolders a set of patterns names, each once, in the order first named. The any-named
 * subfolder (`*`, FILES-24) is no name: see `patternsReachAnySubfolder`. */
export function patternSubfolders(patterns: readonly string[]): string[] {
    const subs = patterns.flatMap(p => {
        const slash = p.indexOf('/');
        return slash < 0 ? [] : [p.slice(0, slash)];
    });
    return [...new Set(subs)].filter(s => s !== ANY_SUBFOLDER);
}

/** Whether a pattern reaches into any one subfolder, whatever it is named (`*` as the folder part, FILES-24). */
export const patternsReachAnySubfolder = (patterns: readonly string[]): boolean =>
    patterns.some(p => p.startsWith(`${ANY_SUBFOLDER}/`));

/** The longest real folder name `*` reaches (FILES-27): a release's name with its regions and
 * revision runs to about 100 characters. */
export const MAX_REACHED_FOLDER_NAME = 128;

/* A real folder's name: a letter, digit, `_`, `(` or `[` first (never `.`, `..` or `-x`), then
 * letters, digits, combining marks, and the space and punctuation a release's name uses. Nothing
 * else: no separator, control, bidi or zero-width character, no default-ignorable one (U+3164,
 * a variation selector: invisible in a name), no `~` or `:` (FILES-27). */
const REACHED_NAME =
    /^(?!.*\p{Default_Ignorable_Code_Point})[\p{L}\p{N}_([][\p{L}\p{N}\p{M}_.\-()[\]',&!+ ]*$/u;
/* the devices Windows opens by name, also with a superscript digit (`COM¹`) */
const REACHED_DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;

/** Whether a real folder's name is one `*` reaches (FILES-27): wider than what a pattern may
 * write (FILES-02), since a disc's folder is named for its release ("Sonic Adventure (USA)"),
 * but never a name that can leave the picked folder, hide, or open as a device. */
export function isReachableFolderName(name: string): boolean {
    if (name.length > MAX_REACHED_FOLDER_NAME || !REACHED_NAME.test(name)) return false;
    if (name.endsWith(' ') || name.endsWith('.')) return false;
    return !REACHED_DEVICE.test((name.split('.')[0] ?? '').trimEnd());
}

/* Letter case folded for A-Z alone, as patterns hold ASCII only: a Unicode fold would let the
 * Kelvin sign match `k` (FILES-03). */
const foldAscii = (s: string): string => s.replace(/[A-Z]/g, c => c.toLowerCase());

/* A pattern split into its folder ('' at the top), as written since it is opened as written,
 * and its name, case-folded. */
function splitPattern(pattern: string): { folder: string; name: string } {
    const slash = pattern.indexOf('/');
    return slash < 0
        ? { folder: '', name: foldAscii(pattern) }
        : { folder: pattern.slice(0, slash), name: foldAscii(pattern.slice(slash + 1)) };
}

/* whether `name` (lower-cased) is matched whole by `glob` (lower-cased, `*` any run) */
function globMatches(glob: string, name: string): boolean {
    const pieces = glob.split('*');
    const first = pieces[0] ?? '';
    const last = pieces[pieces.length - 1] ?? '';
    if (pieces.length === 1) return name === glob;
    if (!name.startsWith(first) || name.length < first.length + last.length) return false;
    if (!name.endsWith(last)) return false;
    let at = first.length;
    const end = name.length - last.length;
    for (const piece of pieces.slice(1, -1)) {
        const found = name.indexOf(piece, at);
        if (found < 0 || found + piece.length > end) return false;
        at = found + piece.length;
    }
    return true;
}

/** Whether a file named `name`, at the top of the picked folder (`folder` '') or in its
 * subfolder `folder` (as the pattern writes it; a `*` folder part takes any name FILES-27 reaches), is one `patterns` declare: its whole name, in
 * any letter case of A-Z, and never a hidden file (FILES-03). */
export function declaresFile(patterns: readonly string[], folder: string, name: string): boolean {
    if (name.startsWith('.')) return false;
    const lower = foldAscii(name);
    return patterns.some(p => {
        const s = splitPattern(p);
        const folderOk =
            s.folder === ANY_SUBFOLDER
                ? folder !== '' && isReachableFolderName(folder)
                : s.folder === folder;
        return folderOk && globMatches(s.name, lower);
    });
}

/** Whether a pattern's name ends in a `*`, so it takes files of any type (`*`, `a*`, `*.*`). */
export const takesAnyType = (pattern: string): boolean => pattern.endsWith('*');

/** Whether there are patterns and each names a type or a name (none ends in `*`), so the
 * location says which files it wants and gets the larger file limit (FILES-03, SETTINGS-52). */
export function patternsNameTheirFiles(patterns: readonly string[]): boolean {
    return patterns.length > 0 && !patterns.some(takesAnyType);
}

/** Why a list of patterns can't be a location's `files`, or null: two that name one folder in
 * different letter case would open it twice on Windows. */
export function filePatternsProblem(patterns: readonly string[]): string | null {
    const subs = patternSubfolders(patterns);
    const folded = new Set(subs.map(foldAscii));
    return folded.size === subs.length ? null : 'names one subfolder in two letter cases';
}
