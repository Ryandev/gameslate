import { Bytes, SignatureSchema } from '@mabelguide/sdk';
import type { GameMemory, GamePlugin, PluginSession } from '@mabelguide/sdk/plugin';
import type { ElfSymbol, LoadedBuild } from './elf.js';
import { monotonicMs } from './clock.js';
import { currentOs } from './os/current.js';
import { processesOf, type Os } from './os/os.js';
import type {
    ConsoleMemory,
    MemoryRegion,
    ProcessMemory,
    SharedMapping,
} from './platforms/common/console-memory.js';
import type { ConsoleImage } from './platforms/platform.js';
import { MonoReader } from './mono/mono-reader.js';
import { scanImage } from './signature-scan.js';

export interface MemoryMapping {
    start: bigint;
    end: bigint;
    readable: boolean;
    pathname: string;
    shared?: SharedMapping;
    /** mapped private (`p`) with no file or name: the only pages a search may skip when unreadable */
    privateAnonymous?: boolean;
}

/** A library the process has loaded. */
export interface LoadedModule {
    readonly base: bigint;
    /** read from the library as it is loaded */
    readonly build: LoadedBuild;
}

export interface MemoryReader {
    readonly pid: number;
    readonly exePath: string;
    readonly buildId: string | null;
    readonly isPie: boolean;
    readonly moduleBase: bigint;
    readonly symbols: ReadonlyMap<string, ElfSymbol>;
    refreshMappings(): void;
    isValidRange(address: bigint, byteLength: number): boolean;
    resolveSymbol(name: string): bigint | null;
    read(address: bigint, byteLength: number): Buffer | null;
    /** the executable's own mapped regions (what a signature scan searches) */
    imageRegions(): Array<{ start: bigint; end: bigint }>;
    /** the library of this file name, or null when the process hasn't loaded it */
    findModule(name: string): LoadedModule | null;
    /** every readable region (what the search for an emulated console's RAM covers) */
    readableRegions(): Array<{ start: bigint; end: bigint }>;
    /** as `readableRegions`, with each `rw-s` region's backing file and offset */
    sharedReadableRegions(): MemoryRegion[];
    /** whether the process still runs */
    running(): boolean;
    close(): void;
}

/** The plugin's view of a reader: reads as Bytes, without the process details or close. */
export function gameMemoryOf(
    reader: MemoryReader,
    commandLine: readonly string[] = [],
): GameMemory {
    const scans = new Map<string, bigint | null>();
    const mono = new MonoReader(reader);
    return {
        buildId: reader.buildId,
        commandLine,
        moduleBase: reader.moduleBase,
        read: (address, byteLength) => {
            const buf = reader.read(address, byteLength);
            return buf ? new Bytes(new Uint8Array(buf.buffer, buf.byteOffset, buf.length)) : null;
        },
        isValidRange: (address, byteLength) => reader.isValidRange(address, byteLength),
        resolveSymbol: name => reader.resolveSymbol(name),
        refreshMappings: () => reader.refreshMappings(),
        scan: signature => {
            /* once per session: the code doesn't move while the game runs */
            const sig = SignatureSchema.parse(signature);
            const key = JSON.stringify(sig);
            const known = scans.get(key);
            if (known !== undefined) return known;
            const found = scanImage(
                { regions: reader.imageRegions(), read: reader.read.bind(reader) },
                sig,
            );
            scans.set(key, found);
            return found;
        },
        mono: { find: query => mono.find(query) },
    };
}

/** A reader as an emulated console's platform searches it: regions keep their `rw-s` identity
 * (a console whose RAM is mapped as mirrors sees one RAM), and mappings can be read again. */
export function processMemoryOf(reader: MemoryReader): ProcessMemory {
    return {
        regions: () => reader.sharedReadableRegions(),
        read: (a, n) => reader.read(a, n),
        refreshMappings: () => reader.refreshMappings(),
    };
}

/**
 * Starts the plugin's session on an open reader: the process's own memory, or for an emulator
 * running a console game, the console's (its platform finds the RAM; regions keep their `rw-s`
 * identity for consoles whose RAM is mirrored). The core owns the reader: it is closed when the
 * plugin declines to start (or the emulated game hasn't booted yet), and after the plugin's own
 * clean-up when the session closes.
 */
export function openPluginSession(
    plugin: GamePlugin,
    reader: MemoryReader,
    emulated?: ConsoleImage,
    os?: Os,
): ReadingSession | null {
    return startSession(plugin, reader, () => {
        const processes = processesOf(os ?? currentOs());
        const commandLine = processes.commandLine(reader.pid);
        return emulated
            ? emulated.attach(processMemoryOf(reader), commandLine, {
                  memPath: processes.memoryFile(reader.pid),
              })
            : gameMemoryOf(reader, commandLine);
    });
}

/**
 * The plugin's session on a PC game's reader on Windows (WINGAME-19): the program's own memory
 * with no command line, which the OS can't give for a process opened only for reading and which
 * the plugin is never told by guess. The core owns the reader as `openPluginSession` says.
 */
export function openGameSession(plugin: GamePlugin, reader: MemoryReader): PluginSession | null {
    return startSession(plugin, reader, () => gameMemoryOf(reader, []));
}

/** A plugin's session as the core's readers hold it. */
export interface ReadingSession extends PluginSession {
    /** whether the memory it reads is no longer the game's (`ConsoleMemory.isGone`) */
    gone(): boolean;
}

/** A plugin whose code the core opens for a reading and frees after (the daemon's opener): it is
 * asked for a hold while a reading lives, and the returned call lets go. A plugin without it has
 * nothing to keep open. */
export interface HoldsWhileRead {
    holdWhileRead?(): () => void;
}

/** How long after a new session failed to start the next try is, the plugin not switched off:
 * doubling at each failure in a row, up to the cap. */
export const FIRST_REOPEN_GAP_MS = 1200;
export const MAX_REOPEN_GAP_MS = 60_000;

/**
 * The plugin's session on `memory`, for every reader the core has (REPORTS-53, 54). When the
 * sandbox switches the plugin off, the dead session is closed and a new one opened on the same
 * memory, at the first poll a fresh runtime is allowed; until then a poll has no state and reads
 * nothing. The reader sees one session throughout, so its game is never said to have stopped.
 */
export function sessionOn(
    plugin: GamePlugin & HoldsWhileRead,
    memory: GameMemory & Pick<ConsoleMemory, 'isGone'>,
    now: () => number = monotonicMs,
): ReadingSession | null {
    /* held from before the first try until the reading ends, so the retry gap below can outlast any
     * close wait (PLUGINLOAD-12); let go once, whichever way the reading ends */
    const hold = plugin.holdWhileRead?.();
    let held = hold !== undefined;
    const letGo = () => {
        if (!held) return;
        held = false;
        hold?.();
    };
    let session: PluginSession | null = null;
    try {
        session = plugin.createSession(memory);
    } finally {
        if (!session) letGo();
    }
    if (!session) return null;
    let closed = false;
    let nextTryAt = -Infinity;
    let gapMs = FIRST_REOPEN_GAP_MS;
    const live = (): PluginSession | null => {
        /* no session: the last try to open one again failed */
        const off = session ? session.switchedOff?.() : plugin.switchedOff?.();
        if (session && !off) return session;
        /* a dead session has no state to give: asked only so that it tells its reading stopped */
        void session?.poll();
        if (off && off.retryInMs > 0) return null;
        if (!session && now() < nextTryAt) return null;
        /* set before the try, which may throw */
        nextTryAt = now() + gapMs;
        gapMs = Math.min(gapMs * 2, MAX_REOPEN_GAP_MS);
        const ended = session;
        session = null;
        ended?.close();
        try {
            memory.refreshMappings();
        } catch {
            /* Recovered: the mappings of the last refresh stay; the plugin starts on those, or
             * declines and is asked again at the next poll. */
        }
        session = plugin.createSession(memory);
        if (session) gapMs = FIRST_REOPEN_GAP_MS;
        return session;
    };
    return {
        /* closed: a late poll must not open a session nobody would close */
        poll: () => (closed ? null : (live()?.poll() ?? null)),
        gone: () => memory.isGone?.() ?? false,
        close: () => {
            closed = true;
            try {
                session?.close();
            } finally {
                letGo();
            }
        },
    };
}

function startSession(
    plugin: GamePlugin,
    reader: MemoryReader,
    memoryOf: () => (GameMemory & Pick<ConsoleMemory, 'isGone'>) | null,
): ReadingSession | null {
    let session: ReadingSession | null = null;
    try {
        const memory = memoryOf();
        session = memory ? sessionOn(plugin, memory) : null;
    } finally {
        if (!session) reader.close();
    }
    const started: ReadingSession | null = session;
    if (!started) return null;
    return {
        poll: () => started.poll(),
        gone: () => started.gone(),
        close: () => {
            try {
                started.close();
            } finally {
                reader.close();
            }
        },
    };
}
