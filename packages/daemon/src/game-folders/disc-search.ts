import fs from 'node:fs';
import path from 'node:path';
import {
    declaredFiles,
    isWithin,
    takesAnyType,
    patternSubfolders,
    type DiscStatus,
    type PluginManifest,
} from '@gameslate/sdk';
import type { Platform } from '@gameslate/sources';
import type { PinnedSource } from '../config/build-pins.js';
import {
    judgeInputFolder,
    shown,
    subfolderIsGame,
    unreadableText,
    type PcGameFolders,
} from './game-folders.js';
import { folderInputs } from './input-folders.js';
import { isInsideOff, type FolderSwitchesNow } from './switched-off.js';

/*
 * The disc found by itself on Windows (docs/specs/windows-installer.md, DISC-01..06): a browser
 * can't hand GameSlate a path, so it looks in the folders the loaded plugins declare for their
 * games, judged by the folder rule first, and identifies each disc image by its header only. The
 * whole image is hashed later, for the one disc kept (process-match.ts's pin check).
 */

/** The disc image types searched: never an `.m3u`, whose entries could name any path. */
export const DISC_EXTENSIONS: readonly string[] = ['.cue', '.bin', '.iso', '.img'];

const isDiscFile = (name: string): boolean =>
    DISC_EXTENSIONS.includes(path.extname(name).toLowerCase());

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

/** Whether the search looks for this game's disc at all: some folder it declares holds a disc's
 * file type (a game read from a cartridge's ROM has none). */
export const hasDiscToFind = (game: Pick<Game, 'inputs'>): boolean =>
    game.inputs.some(input => discPatterns(declaredFiles(input)).length > 0);

/* a .cue is a few lines; the PS1 parser reads no more (psx-process.ts) */
const MAX_CUE_BYTES = 65536;
/* the most folders named where a disc goes */
const SUGGESTED_FOLDERS = 3;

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
export interface NotRead {
    name: string;
    why: 'unreadable' | 'other-version';
}

/** What one search found. */
export type DiscLook =
    | { kind: 'found'; disc: FoundDisc }
    /* `switchedOff`: the folders not looked in, as the player switched them off (DISC-23) */
    | { kind: 'none'; folders: string[]; notRead: NotRead[]; switchedOff?: string[] }
    | { kind: 'several'; files: string[] }
    /* no search: where the player's own files are isn't known yet (FILES-19) */
    | { kind: 'cant-tell'; reason: string };

/* every FILE line of a cue sheet, quoted or not: each must pass, whichever the parser reads */
const FILE_LINE = /^\s*FILE\s+(?:"([^"]*)"|(\S+))/gim;

/** Why a found `.cue`'s track names are no disc's (DISC-06), or null: each must be a bare file
 * name beside the cue (no folder part, so no folder link on the way can lead elsewhere) and,
 * where it is there, a plain file that stays in the cue's folder. Never opens a track that
 * fails. */
export function cueProblem(cueText: string, cueDir: string, pc: PcGameFolders): string | null {
    const names = cueTracks(cueText);
    if (names.length === 0) return 'it names no track';
    const realDir = pc.host.ruleForm(pc.host.realFolder(cueDir));
    for (const name of names) {
        if (!plainRelative(name)) return `its track "${name}" isn't a file name beside it`;
        const track = path.join(cueDir, name);
        const stat = fs.lstatSync(track, { throwIfNoEntry: false });
        if (!stat) continue;
        if (!stat.isFile()) return `its track ${name} isn't a plain file`;
        const real = pc.host.ruleForm(fs.realpathSync.native(track));
        if (!isWithin(real, realDir) || real === realDir)
            return `its track ${name} leads out of its folder`;
    }
    return null;
}

/* a bare file name: no folder, drive, root or stream part, and not `.` or `..` */
function plainRelative(name: string): boolean {
    return name !== '' && name !== '.' && name !== '..' && !/[:\\/]/.test(name);
}

/* the cue's track names, for its cache key: a cue's answer changes with its tracks */
function cueTracks(cueText: string): string[] {
    return [...cueText.matchAll(FILE_LINE)].map(m => m[1] ?? m[2] ?? '');
}

/** What identifying a file read: a disc (its build, data track, and why no plugin reads it when
 * another version of its game is read), or no disc a platform knows. */
type Identified =
    | {
          kind: 'disc';
          buildId: string;
          track: string;
          otherVersion: (verified: readonly string[]) => string | null;
      }
    | { kind: 'no disc' };

/* what one search gathers, folder by folder */
interface SearchInto {
    found: Map<string, FoundDisc>;
    notRead: NotRead[];
    suggested: Array<{ folder: string; there: boolean }>;
    lines: Set<string>;
    switches: FolderSwitchesNow;
    switchedOff: Set<string>;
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
            /** the folders the player switched off, or why nothing can tell */
            switches: (pc: PcGameFolders) => FolderSwitchesNow | { problem: string };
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
        const switches = this.o.switches(pc);
        if ('problem' in switches) return { kind: 'cant-tell', reason: switches.problem };
        const at = { pc, lines, switches };
        const look = this.discsOf(games, plugins, at);
        if (look.kind !== 'none' || blocked.length === 0) return look;
        const other = this.discsOf(games, blocked, at, true);
        const saysNothing =
            look.folders.length === 0 && look.notRead.length === 0 && !look.switchedOff;
        return other.kind !== 'none' || saysNothing ? other : look;
    }

    /* the discs `plugins` read */
    private discsOf(
        games: readonly Game[],
        plugins: readonly PinnedSource[],
        { pc, ...at }: { pc: PcGameFolders } & Pick<SearchInto, 'lines' | 'switches'>,
        /* blocked games' discs: none would be read, so "keep one" is no advice (DISC-22) */
        oneWillDo = false,
    ): DiscLook {
        const into: SearchInto = {
            ...at,
            found: new Map(),
            notRead: [],
            suggested: [],
            switchedOff: new Set(),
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
            notRead: into.notRead,
            ...(into.switchedOff.size > 0 ? { switchedOff: [...into.switchedOff] } : {}),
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
        const { off, held } = into.switches;
        if (held(at.game.id) || off.includes(pc.host.ruleForm(judged.dir))) {
            if (fs.existsSync(judged.dir)) into.switchedOff.add(shown(judged.dir, pc.homePath));
            return;
        }
        const files = this.filesIn(judged.dir, at.patterns, pc);
        if ('unreadable' in files) {
            into.notRead.push({ name: shown(judged.dir, pc.homePath), why: 'unreadable' });
            into.lines.add(files.unreadable);
            return;
        }
        into.suggested.push({ folder: judged.dir, there: fs.existsSync(judged.dir) });
        const where = { folder: judged.dir, game: at.game, readers: at.readers };
        for (const file of files.files) {
            const dir = pc.host.realFolder(path.dirname(file));
            if (isInsideOff({ dir, from: judged.dir }, off, pc)) {
                into.switchedOff.add(shown(dir, pc.homePath));
                continue;
            }
            const why = this.consider(file, where, pc, into.found);
            if (!why) continue;
            into.notRead.push({ name: path.basename(file), why: why.why });
            into.lines.add(why.line);
        }
    }

    /* a folder's disc files, cues first (a cue names the disc its track is); one that can't be
     * listed, or is over the build limits, is a folder the search couldn't read */
    private filesIn(
        dir: string,
        patterns: readonly string[],
        pc: PcGameFolders,
    ): { files: string[] } | { unreadable: string } {
        try {
            const files = folderInputs(dir, patterns, d => subfolderIsGame(d, pc)).filter(
                isDiscFile,
            );
            const cue = (f: string) => path.extname(f).toLowerCase() === '.cue';
            return { files: [...files.filter(cue), ...files.filter(f => !cue(f))] };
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
    ): { why: NotRead['why']; line: string } | null {
        const id = this.identify(file, pc);
        if ('unreadable' in id)
            return { why: 'unreadable', line: `Looking for a disc: ${file}: ${id.unreadable}` };
        if (id.kind === 'no disc') return null;
        if (!readers.some(r => r.supportedBuildIds.has(id.buildId))) {
            const other = id.otherVersion(readers.flatMap(r => [...r.supportedBuildIds.keys()]));
            return other === null
                ? null
                : { why: 'other-version', line: `Looking for a disc: ${file}: ${other}` };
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
        case 'none':
            return {
                kind: 'none',
                folders: look.folders,
                unreadable: look.notRead.filter(n => n.why === 'unreadable').map(n => n.name),
                otherVersions: look.notRead.filter(n => n.why === 'other-version').map(n => n.name),
                ...(look.switchedOff ? { switchedOff: look.switchedOff } : {}),
            };
        case 'several':
            return { kind: 'several', files: look.files };
        case 'cant-tell':
            return look;
    }
}
