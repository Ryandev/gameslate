import fs from 'node:fs';
import path from 'node:path';
import {
    declaredFiles,
    type DiscRegion,
    isWithin,
    takesAnyType,
    patternSubfolders,
    type DiscStatus,
    type PluginManifest,
} from '@mabelguide/sdk';
import type { Platform } from '@mabelguide/sources';
import type { PinnedSource } from '../config/build-pins.js';
import {
    judgeInputFolder,
    shown,
    subfolderIsGame,
    unreadableText,
    type PcGameFolders,
} from './game-folders.js';
import { cueProblem, cueTracks, plainRelative } from './cue-sheet.js';
import { folderFiles, folderInputs, InputLimitError } from './input-folders.js';

/*
 * The disc found by itself on Windows (docs/specs/windows-installer.md, DISC-01..06): a browser
 * can't hand Mabel a path, so it looks in the folders the loaded plugins declare for their
 * games, judged by the folder rule first, and identifies each disc image by its header only. The
 * whole image is hashed later, for the one disc kept (process-match.ts's pin check).
 */

/** The disc image types searched: never an `.m3u`, whose entries could name any path. */
export const DISC_EXTENSIONS: readonly string[] = ['.cue', '.bin', '.iso', '.img'];

const isDiscFile = (name: string): boolean =>
    DISC_EXTENSIONS.includes(path.extname(name).toLowerCase());

/** Forms of a disc Mabel can't read, named for what they are when found (DISC-23). Never opened:
 * the core's own list, matched on the last extension alone. */
export const UNREAD_DISC_FORMS: readonly string[] = [
    '.chd',
    '.pbp',
    '.ecm',
    '.mdf',
    '.nrg',
    '.cso',
    '.gcz',
    '.rvz',
    '.wia',
];

const unreadForm = (name: string): string | undefined =>
    UNREAD_DISC_FORMS.find(f => f === path.extname(name).toLowerCase());

/* where the declared discs go, with each unread form's type in place of theirs (DISC-28) */
const formPatterns = (patterns: readonly string[]): string[] => [
    ...new Set(
        patterns.flatMap(p => {
            const folder = p.slice(0, p.lastIndexOf('/') + 1);
            return UNREAD_DISC_FORMS.map(f => `${folder}*${f}`);
        }),
    ),
];

/** The declared patterns a disc can be among (FILES-16): those ending in a disc's type, a bare
 * `*` taken as each disc type in its folder, and any other name ending in `*` as written, whose
 * files are then kept to the disc types. */
export function discPatterns(patterns: readonly string[]): string[] {
    return patterns.flatMap(p => {
        const slash = p.lastIndexOf('/') + 1;
        if (p.slice(slash) === '*') return DISC_EXTENSIONS.map(e => `${p.slice(0, slash)}*${e}`);
        return takesAnyType(p) || isDiscFile(p) ? [p] : [];
    });
}

/* the disc file types the patterns declare, in the order of DISC_EXTENSIONS (DISC-23) */
function readsOf(patterns: readonly string[]): string[] {
    const named = new Set(
        patterns.flatMap(p => (isDiscFile(p) ? [path.extname(p).toLowerCase()] : DISC_EXTENSIONS)),
    );
    return DISC_EXTENSIONS.filter(e => named.has(e));
}

/** Whether the search looks for this game's disc at all: some folder it declares holds a disc's
 * file type (a game read from a cartridge's ROM has none). */
export const hasDiscToFind = (game: Pick<Game, 'inputs'>): boolean =>
    game.inputs.some(input => discPatterns(declaredFiles(input)).length > 0);

/* a .cue is a few lines; the PS1 parser reads no more (psx-process.ts) */
const MAX_CUE_BYTES = 65536;
/* the most folders named where a disc goes */
const SUGGESTED_FOLDERS = 3;
/* the most files named as not read; the rest are counted (DISC-27) */
const NAMED_NOT_READ = 3;

type Game = PluginManifest['games'][number];

/** A disc found: its file (the `.cue`, or the image found alone), the data track its header was
 * read from (what the reader is handed: the track checked, never the cue read again), and what
 * it is. */
export interface FoundDisc {
    file: string;
    track: string;
    gameId: string;
    title: string;
    /** the game folder it was found in, real */
    folder: string;
}

/** A file or folder the search couldn't use, and why, by name only (DISC-05). */
export type NotRead =
    | { name: string; why: 'unreadable' | 'other-version' }
    /* a form Mabel can't read: its type, ".chd" (DISC-23) */
    | { name: string; why: 'other-form'; form: string }
    /* a plugin-listed serial of another region, and the region the game's plugin reads (DISC-24) */
    | { name: string; why: 'other-region'; region: DiscRegion; reads: DiscRegion };

/** What one search found. */
export type DiscLook =
    | { kind: 'found'; disc: FoundDisc }
    /* `reads`: the disc file types the searched games' inputs declare (DISC-23) */
    | { kind: 'none'; folders: string[]; notRead: NotRead[]; reads: string[] }
    | { kind: 'several'; files: string[] }
    /* no search: where the player's own files are isn't known yet (FILES-19) */
    | { kind: 'cant-tell'; reason: string };

type DistributiveOmit<T, K extends string> = T extends unknown ? Omit<T, K> : never;

/* a disc whose serial the game's plugin lists under another region (DISC-24): only a listed serial,
 * never a guess, so a platform giving none says nothing */
function otherRegionOf(
    game: Game,
    serial: string | undefined,
    file: string,
): { notRead: DistributiveOmit<NotRead, 'name'>; line: string } | null {
    const { region: reads, otherRegions } = game;
    if (serial === undefined || reads === undefined) return null;
    const listed = otherRegions?.find(o => o.serials.includes(serial));
    if (listed === undefined) return null;
    return {
        notRead: { why: 'other-region', region: listed.region, reads },
        line: `Looking for a disc: ${file}: ${serial} is listed as a ${listed.region} disc of a game read from ${reads} discs`,
    };
}

/** What identifying a file read: a disc (its build, data track, and why no plugin reads it when
 * another version of its game is read), or no disc a platform knows. */
type Identified =
    | {
          kind: 'disc';
          buildId: string;
          track: string;
          /* the serial the platform read from the disc, when it gives one (DISC-24) */
          serial: string | undefined;
          otherVersion: (verified: readonly string[]) => string | null;
      }
    | { kind: 'no disc' };

/* what one search gathers, folder by folder */
interface SearchInto {
    found: Map<string, FoundDisc>;
    /* one entry a file, by its disc's data track (DISC-27) */
    notRead: Map<string, NotRead>;
    /* each folder searched, for the forms looked for once no disc was found (DISC-28) */
    searched: Map<string, { dir: string; patterns: readonly string[] }>;
    reads: Set<string>;
    suggested: Array<{ folder: string; there: boolean }>;
    lines: Set<string>;
}

/* identifications kept: a search runs every few seconds over the same files */
const MAX_KNOWN = 256;

/** Looks for discs the loaded plugins read, in their games' declared folders (DISC-01). */
export class DiscSearch {
    private readonly known = new Map<string, Identified>();
    private said = new Set<string>();

    constructor(
        private readonly o: {
            platforms: readonly Platform[];
            log: (line: string) => void;
        },
    ) {}

    /** One search over `games`, for the discs `plugins` read, in `pc`'s game folders. Only when
     * there is none, one of the `blocked` games' is looked for, so it isn't said to be missing
     * (SETTINGS-75); beside an allowed game's it never makes two. */
    look(
        games: readonly Game[],
        plugins: readonly PinnedSource[],
        pc: PcGameFolders,
        blocked: readonly PinnedSource[] = [],
    ): DiscLook {
        const lines = new Set<string>();
        const look = this.lookFor(games, { plugins, blocked }, pc, lines);
        /* each problem said in the log once, and again only after it went away */
        for (const line of lines) if (!this.said.has(line)) this.o.log(line);
        this.said = lines;
        return look;
    }

    private lookFor(
        games: readonly Game[],
        { plugins, blocked }: Record<'plugins' | 'blocked', readonly PinnedSource[]>,
        pc: PcGameFolders,
        lines: Set<string>,
    ): DiscLook {
        /* nowhere while Windows hasn't said where the player's own files are (FILES-16, 19) */
        if (pc.buildFoldersProblem !== null) {
            lines.add(`Looking for a disc: ${pc.buildFoldersProblem}`);
            return { kind: 'cant-tell', reason: pc.buildFoldersProblem };
        }
        const look = this.discsOf(games, plugins, pc, lines);
        if (look.kind !== 'none' || blocked.length === 0) return look;
        const other = this.discsOf(games, blocked, pc, lines, true);
        const saysNothing = look.folders.length === 0 && look.notRead.length === 0;
        return other.kind !== 'none' || saysNothing ? other : look;
    }

    /* the discs `plugins` read */
    private discsOf(
        games: readonly Game[],
        plugins: readonly PinnedSource[],
        pc: PcGameFolders,
        lines: Set<string>,
        /* blocked games' discs: none would be read, so "keep one" is no advice (DISC-22) */
        oneWillDo = false,
    ): DiscLook {
        const into: SearchInto = {
            found: new Map(),
            notRead: new Map(),
            searched: new Map(),
            reads: new Set(),
            suggested: [],
            lines,
        };
        this.searchGames(games, plugins, pc, into);
        const discs = [...into.found.values()];
        const [only] = discs;
        if (only && discs.length === 1) return { kind: 'found', disc: only };
        if (only && oneWillDo) return { kind: 'found', disc: only };
        if (discs.length > 1)
            return { kind: 'several', files: discs.map(d => path.basename(d.file)) };
        return {
            kind: 'none',
            folders: suggestedFolders(into.suggested, pc),
            notRead: [...into.notRead.values()],
            reads: DISC_EXTENSIONS.filter(e => into.reads.has(e)),
        };
    }

    /* every declared folder of the games `plugins` read */
    private searchGames(
        games: readonly Game[],
        plugins: readonly PinnedSource[],
        pc: PcGameFolders,
        into: SearchInto,
    ): void {
        for (const game of games) {
            const readers = plugins.filter(p => p.gameId === game.id);
            if (readers.length === 0) continue;
            for (const input of game.inputs) {
                const patterns = discPatterns(declaredFiles(input));
                if (patterns.length === 0) continue;
                for (const folder of input.folders)
                    this.searchFolder({ folder, patterns, game, readers }, pc, into);
            }
        }
        if (into.found.size === 0) this.nameOtherForms(pc, into);
    }

    /* the unread forms in the folders searched, by name alone (DISC-23, DISC-28): after the search,
     * and only when no readable disc was found, so they can't keep one from being found */
    private nameOtherForms(pc: PcGameFolders, into: SearchInto): void {
        for (const { dir, patterns } of into.searched.values()) {
            let names: string[];
            try {
                names = folderFiles(dir, formPatterns(patterns), d => subfolderIsGame(d, pc));
            } catch (e) {
                /* Recovered: the forms are only advice beside "didn't find a disc", so a folder
                 * that can't be listed, or holds too many folders, names none; a folder that
                 * can't be listed is said in the log */
                if (!(e instanceof InputLimitError))
                    into.lines.add(
                        `Looking for forms of a disc in ${dir}: ${unreadableText(e, pc.homePath)}`,
                    );
                continue;
            }
            for (const file of names) {
                const form = unreadForm(file);
                if (form === undefined) continue;
                const key = pc.host.ruleForm(file);
                if (!into.notRead.has(key))
                    into.notRead.set(key, { name: path.basename(file), why: 'other-form', form });
            }
        }
    }

    /* one declared folder, if the folder rule offers it as a game folder */
    private searchFolder(
        at: {
            folder: string;
            patterns: readonly string[];
            game: Game;
            readers: readonly PinnedSource[];
        },
        pc: PcGameFolders,
        into: SearchInto,
    ): void {
        const judged = judgeInputFolder(at.folder, patternSubfolders(at.patterns), pc);
        if (judged.verdict !== 'game') return;
        const files = this.filesIn(judged.dir, at.patterns, pc);
        if ('unreadable' in files) {
            into.notRead.set(`folder\0${pc.host.ruleForm(judged.dir)}`, {
                name: shown(judged.dir, pc.homePath),
                why: 'unreadable',
            });
            into.lines.add(files.unreadable);
            return;
        }
        for (const e of readsOf(at.patterns)) into.reads.add(e);
        into.searched.set(`${judged.dir}\0${at.patterns.join('\0')}`, {
            dir: judged.dir,
            patterns: at.patterns,
        });
        into.suggested.push({ folder: judged.dir, there: fs.existsSync(judged.dir) });
        const where = { folder: judged.dir, game: at.game, readers: at.readers };
        for (const file of files) {
            const why = this.consider(file, where, pc, into.found);
            if (!why) continue;
            if (!into.notRead.has(why.key))
                into.notRead.set(why.key, { name: path.basename(file), ...why.notRead });
            into.lines.add(why.line);
        }
    }

    /* a folder's disc files, cues first (a cue names the disc its track is); one that can't be
     * listed, or is over the build limits, is a folder the search couldn't read */
    private filesIn(
        dir: string,
        patterns: readonly string[],
        pc: PcGameFolders,
    ): string[] | { unreadable: string } {
        try {
            const all = folderInputs(dir, patterns, d => subfolderIsGame(d, pc));
            const files = all.filter(isDiscFile);
            const cue = (f: string) => path.extname(f).toLowerCase() === '.cue';
            return [...files.filter(cue), ...files.filter(f => !cue(f))];
        } catch (e) {
            /* Recovered: an unreadable folder is returned as an 'unreadable' result carrying the
             * reason, shown to the player */
            return {
                unreadable: `Looking for a disc in ${dir}: ${unreadableText(e, pc.homePath)}`,
            };
        }
    }

    /* a file kept when a reader reads its build; why it isn't, when that's worth saying */
    private consider(
        file: string,
        { folder, game, readers }: { folder: string; game: Game; readers: readonly PinnedSource[] },
        pc: PcGameFolders,
        found: Map<string, FoundDisc>,
    ): { key: string; notRead: DistributiveOmit<NotRead, 'name'>; line: string } | null {
        const id = this.identify(file, pc);
        if ('unreadable' in id)
            return {
                key: pc.host.ruleForm(file),
                notRead: { why: 'unreadable' },
                line: `Looking for a disc: ${file}: ${id.unreadable}`,
            };
        if (id.kind === 'no disc') return null;
        if (!readers.some(r => r.supportedBuildIds.has(id.buildId))) {
            const other = id.otherVersion(readers.flatMap(r => [...r.supportedBuildIds.keys()]));
            const key = pc.host.ruleForm(id.track);
            if (other !== null)
                return {
                    key,
                    notRead: { why: 'other-version' },
                    line: `Looking for a disc: ${file}: ${other}`,
                };
            const region = otherRegionOf(game, id.serial, file);
            return region && { key, ...region };
        }
        const key = pc.host.ruleForm(id.track);
        if (!found.has(key))
            found.set(key, { file, track: id.track, gameId: game.id, title: game.title, folder });
        return null;
    }

    /* the file's identification, kept while it and (for a cue) its tracks stay the same; a read
     * that failed is said, and tried again at the next search */
    private identify(file: string, pc: PcGameFolders): Identified | { unreadable: string } {
        try {
            const key = this.keyOf(file);
            if (key === null) return { kind: 'no disc' };
            const kept = this.known.get(key);
            if (kept) return kept;
            const identified = this.readHeader(file, pc);
            if (this.known.size >= MAX_KNOWN) this.known.clear();
            this.known.set(key, identified);
            return identified;
        } catch (e) {
            /* Recovered: an unidentifiable disc is returned as an 'unreadable' result carrying
             * the reason, shown to the player */
            return { unreadable: e instanceof Error ? e.message : String(e) };
        }
    }

    /* file, size and change time, and a cue's tracks' too; null for a file gone or a cue too big */
    private keyOf(file: string): string | null {
        const stamp = (f: string) => {
            const st = fs.statSync(f, { throwIfNoEntry: false });
            return st ? `${f}\0${st.size}\0${st.mtimeMs}` : `${f}\0-`;
        };
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (!stat) return null;
        if (path.extname(file).toLowerCase() !== '.cue') return stamp(file);
        if (stat.size > MAX_CUE_BYTES) return null;
        const tracks = cueTracks(fs.readFileSync(file, 'utf8'))
            .filter(plainRelative)
            .map(t => stamp(path.join(path.dirname(file), t)));
        return [stamp(file), ...tracks].join('\n');
    }

    private readHeader(file: string, pc: PcGameFolders): Identified {
        if (path.extname(file).toLowerCase() === '.cue') {
            const problem = cueProblem(fs.readFileSync(file, 'utf8'), path.dirname(file), pc);
            if (problem) {
                this.o.log(`Not a disc: ${file}: ${problem}`);
                return { kind: 'no disc' };
            }
        }
        /* a platform that throws found its kind of file and couldn't read it (process-match's
         * rule for a named disc): said, never taken for "no disc" */
        for (const platform of this.o.platforms) {
            const image = platform.identify([file]);
            if (image)
                return {
                    kind: 'disc',
                    buildId: image.buildId,
                    track: image.path,
                    serial: image.discSerial,
                    otherVersion: verified => image.unverifiedRevision(verified),
                };
        }
        return { kind: 'no disc' };
    }
}

/* where to put a disc: folders that are there first, then those not hidden (a dot folder is a
 * poor place to ask a player to put files), each named as screens name folders */
function suggestedFolders(
    folders: ReadonlyArray<{ folder: string; there: boolean }>,
    pc: PcGameFolders,
): string[] {
    /* a dot folder under home, or anywhere in a folder outside it */
    const hidden = (f: string) =>
        /[\\/]\./.test(isWithin(f, pc.homePath) ? f.slice(pc.homePath.length) : f);
    const rank = (f: { folder: string; there: boolean }) =>
        (f.there ? 0 : 2) + (hidden(f.folder) ? 1 : 0);
    const named = [...folders]
        .map((f, i) => ({ ...f, i }))
        .sort((a, b) => rank(a) - rank(b) || a.i - b.i)
        .map(f => shown(f.folder, pc.homePath));
    return [...new Set(named)].slice(0, SUGGESTED_FOLDERS);
}

/** The disc's status as screens see it (DISC-02, 03, 05): file names and folders as `~/…`. */
export function discStatusOf(look: DiscLook, pc: Pick<PcGameFolders, 'homePath'>): DiscStatus {
    switch (look.kind) {
        case 'found':
            return {
                kind: 'found',
                game: look.disc.title,
                file: path.basename(look.disc.file),
                folder: shown(look.disc.folder, pc.homePath),
            };
        case 'none': {
            const named = look.notRead.slice(0, NAMED_NOT_READ);
            return {
                kind: 'none',
                folders: look.folders,
                reads: look.reads,
                notNamed: look.notRead.length - named.length,
                unreadable: named.filter(n => n.why === 'unreadable').map(n => n.name),
                otherVersions: named.filter(n => n.why === 'other-version').map(n => n.name),
                otherForms: named.flatMap(n =>
                    n.why === 'other-form' ? [{ file: n.name, form: n.form }] : [],
                ),
                otherRegions: named.flatMap(n =>
                    n.why === 'other-region'
                        ? [{ file: n.name, region: n.region, reads: n.reads }]
                        : [],
                ),
            };
        }
        case 'several':
            return { kind: 'several', files: look.files };
        case 'cant-tell':
            return look;
    }
}
