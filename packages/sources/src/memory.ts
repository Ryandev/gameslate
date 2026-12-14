import fs from 'node:fs';
import path from 'node:path';
import { parseElfFile, type ElfSymbol } from './elf.js';
import { parsePeFile, type PeBinaryInfo } from './pe.js';
import { Bytes, SignatureSchema } from '@gameslate/sdk';
import { scanImage } from './signature-scan.js';
import type {
    MemoryRegion,
    ProcessMemory,
    SharedMapping,
} from './platforms/common/console-memory.js';
import type { ConsoleImage } from './platforms/platform.js';
import type { GameMemory, GamePlugin, PluginSession } from '@gameslate/sdk/plugin';

export interface MemoryMapping {
    start: bigint;
    end: bigint;
    readable: boolean;
    pathname: string;
    shared?: SharedMapping;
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
    /** every readable region (what the search for an emulated console's RAM covers) */
    readableRegions(): Array<{ start: bigint; end: bigint }>;
    /** as `readableRegions`, with each `rw-s` region's backing file and offset */
    sharedReadableRegions(): MemoryRegion[];
    close(): void;
}

/* A `rw-s` mapping of a file (inode 0 is anonymous shared memory, with no file to alias). */
function sharedMappingOf(
    line: string,
    parts: readonly string[],
    pathname: string,
): SharedMapping | undefined {
    const [, perms, offsetHex, dev, inode] = parts;
    if (!perms?.includes('s') || inode === '0') return undefined;
    if (!offsetHex || !dev || !inode || !/^[0-9a-fA-F]+$/.test(offsetHex)) {
        throw new Error(`a shared mapping in /proc/<pid>/maps without its offset or file: ${line}`);
    }
    return {
        id: `${dev}:${inode}`,
        fileOffset: BigInt('0x' + offsetHex),
        ...(pathname ? { path: pathname } : {}),
    };
}

function parseProcMapsLine(line: string): MemoryMapping | null {
    const trimmed = line.trim();
    if (!trimmed) return null;
    const parts = trimmed.split(/\s+/);
    const [startHex, endHex] = parts[0]?.split('-') ?? [];
    const perms = parts[1];
    if (!startHex || !endHex || !perms) return null;
    const pathname = parts.length >= 6 ? parts.slice(5).join(' ') : '';
    const shared = sharedMappingOf(trimmed, parts, pathname);
    return {
        start: BigInt('0x' + startHex),
        end: BigInt('0x' + endHex),
        readable: perms.includes('r'),
        pathname,
        ...(shared ? { shared } : {}),
    };
}

export function parseProcMaps(mapsText: string): MemoryMapping[] {
    return mapsText
        .split('\n')
        .map(parseProcMapsLine)
        .filter((m): m is MemoryMapping => m !== null);
}

/* a GPU's buffers mapped into the process: never the game's memory, and reading one through
 * /proc/<pid>/mem can fail with EIO (RetroArch running Mario Tennis on 2026-12-05 had 8 MB ones,
 * which failed the whole RAM search) */
const GPU_DEVICE = /^\/dev\/(dri\/|nvidia)/;

/** The mappings a memory search may read: readable, and not a GPU device's. */
export function readableRegionsOf(
    mappings: readonly MemoryMapping[],
): Array<{ start: bigint; end: bigint }> {
    return mappings
        .filter(m => m.readable && !GPU_DEVICE.test(m.pathname))
        .map(m => ({ start: m.start, end: m.end }));
}

/** As `readableRegionsOf`, keeping shared-mapping identity so mirrored `memfd` regions collapse. */
export function sharedReadableRegionsOf(mappings: readonly MemoryMapping[]): MemoryRegion[] {
    return mappings
        .filter(m => m.readable && !GPU_DEVICE.test(m.pathname))
        .map(m => ({ start: m.start, end: m.end, ...(m.shared ? { shared: m.shared } : {}) }));
}

export interface MappedPeExecutable {
    exePath: string;
    moduleBase: bigint;
    pe: PeBinaryInfo;
}

/**
 * Scans `/proc/<pid>/maps` for mapped Windows PE `.exe` images (Wine / Proton).
 * Returns unique `.exe` files ordered by appearance, with `moduleBase` set to the
 * lowest virtual address mapping of that file (where the `MZ` header resides).
 */
export function findMappedPeExecutables(mappings: readonly MemoryMapping[]): MappedPeExecutable[] {
    const seen = new Map<string, bigint>();
    for (const m of mappings) {
        if (!m.pathname || m.pathname.startsWith('[')) continue;
        const cleanPath = m.pathname.replace(/ \(deleted\)$/, '');
        if (!cleanPath.toLowerCase().endsWith('.exe')) continue;
        if (!seen.has(cleanPath)) {
            seen.set(cleanPath, m.start);
        }
    }

    const results: MappedPeExecutable[] = [];
    for (const [exePath, moduleBase] of seen.entries()) {
        const pe = parsePeFile(exePath);
        if (pe) {
            results.push({ exePath, moduleBase, pe });
        }
    }
    return results;
}

export class LinuxProcMemoryReader implements MemoryReader {
    readonly pid: number;
    readonly exePath: string;
    readonly buildId: string | null;
    readonly isPie: boolean;
    readonly moduleBase: bigint;
    readonly symbols: ReadonlyMap<string, ElfSymbol>;

    private fd: number | null = null;
    private mappings: MemoryMapping[] = [];
    private scratch = Buffer.allocUnsafe(8192);

    private constructor(init: {
        pid: number;
        fd: number;
        exePath: string;
        buildId: string | null;
        isPie: boolean;
        moduleBase: bigint;
        symbols: Map<string, ElfSymbol>;
        mappings: MemoryMapping[];
    }) {
        this.pid = init.pid;
        this.fd = init.fd;
        this.exePath = init.exePath;
        this.buildId = init.buildId;
        this.isPie = init.isPie;
        this.moduleBase = init.moduleBase;
        this.symbols = init.symbols;
        this.mappings = init.mappings;
    }

    static open(pid: number, preferredPePath?: string): LinuxProcMemoryReader | null {
        try {
            const mapsText = fs.readFileSync(`/proc/${pid}/maps`, 'utf8');
            const mappings = parseProcMaps(mapsText);

            // 1. Wine / Proton PE64 path when a mapped `.exe` is requested or `/proc/<pid>/exe` is wine preloader
            const procExe = `/proc/${pid}/exe`;
            const realExe = fs.readlinkSync(procExe);
            const realBase = path.basename(realExe).toLowerCase();

            if (preferredPePath || realBase.startsWith('wine')) {
                const peCandidates = findMappedPeExecutables(mappings);
                const chosen = preferredPePath
                    ? peCandidates.find(c => c.exePath === preferredPePath)
                    : (peCandidates.find(
                          c => !c.exePath.toLowerCase().includes('/windows/system32/'),
                      ) ?? peCandidates[0]);
                if (chosen) {
                    const fd = fs.openSync(`/proc/${pid}/mem`, 'r');
                    /* PE images are always relocatable; globals come from offsets, not symbols. */
                    return new LinuxProcMemoryReader({
                        pid,
                        fd,
                        exePath: chosen.exePath,
                        buildId: chosen.pe.buildId,
                        isPie: true,
                        moduleBase: chosen.moduleBase,
                        symbols: new Map(),
                        mappings,
                    });
                }
                if (preferredPePath) return null;
            }

            // 2. Native Linux ELF64 path (including AppImage FUSE mounts)
            const elf = parseElfFile(procExe);
            if (!elf) return null;

            const exeBasename = path.basename(realExe);
            const exeMap =
                mappings.find(m => m.pathname === realExe) ??
                mappings.find(m => path.basename(m.pathname) === exeBasename);
            if (!exeMap) return null;

            const fd = fs.openSync(`/proc/${pid}/mem`, 'r');
            return new LinuxProcMemoryReader({
                pid,
                fd,
                exePath: realExe,
                buildId: elf.buildId,
                isPie: elf.isPie,
                moduleBase: elf.isPie ? exeMap.start : 0n,
                symbols: elf.symbols,
                mappings,
            });
        } catch {
            return null;
        }
    }

    refreshMappings(): void {
        try {
            const mapsText = fs.readFileSync(`/proc/${this.pid}/maps`, 'utf8');
            this.mappings = parseProcMaps(mapsText);
        } catch {
            /* The process exited: keep the old mappings; reads now fail and the session ends. */
        }
    }

    isValidRange(address: bigint, byteLength: number): boolean {
        if (address < 0x10000n || byteLength <= 0) return false;
        const end = address + BigInt(byteLength);
        for (const m of this.mappings) {
            if (m.readable && address >= m.start && end <= m.end) {
                return true;
            }
        }
        return false;
    }

    imageRegions(): Array<{ start: bigint; end: bigint }> {
        return this.mappings
            .filter(m => m.readable && m.pathname === this.exePath)
            .map(m => ({ start: m.start, end: m.end }));
    }

    readableRegions(): Array<{ start: bigint; end: bigint }> {
        return readableRegionsOf(this.mappings);
    }

    sharedReadableRegions(): MemoryRegion[] {
        return sharedReadableRegionsOf(this.mappings);
    }

    resolveSymbol(name: string): bigint | null {
        const sym = this.symbols.get(name);
        if (!sym) return null;
        return this.moduleBase + sym.value;
    }

    read(address: bigint, byteLength: number): Buffer | null {
        if (this.fd === null || !this.isValidRange(address, byteLength)) {
            return null;
        }
        try {
            const target =
                byteLength <= this.scratch.length ? this.scratch : Buffer.allocUnsafe(byteLength);
            // x86_64 user-space virtual addresses are 47-bit (< Number.MAX_SAFE_INTEGER 53-bit)
            if (address > BigInt(Number.MAX_SAFE_INTEGER)) return null;
            const bytesRead = fs.readSync(this.fd, target, 0, byteLength, Number(address));
            if (bytesRead !== byteLength) return null;
            const copy = Buffer.allocUnsafe(byteLength);
            target.copy(copy, 0, 0, byteLength);
            return copy;
        } catch {
            return null;
        }
    }

    close(): void {
        if (this.fd !== null) {
            try {
                fs.closeSync(this.fd);
            } catch {
                /* The process exited; /proc/<pid>/mem is already gone. */
            }
            this.fd = null;
        }
    }
}

/** A process's arguments; empty when it has none or is already gone. */
export function readCommandLine(pid: number): string[] {
    try {
        return fs
            .readFileSync(`/proc/${pid}/cmdline`, 'latin1')
            .split('\0')
            .filter(a => a !== '');
    } catch {
        /* the process exited between matching and opening: it has no arguments to read */
        return [];
    }
}

/** The plugin's view of a reader: reads as Bytes, without the process details or close. */
export function gameMemoryOf(
    reader: MemoryReader,
    commandLine: readonly string[] = [],
): GameMemory {
    const scans = new Map<string, bigint | null>();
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
): PluginSession | null {
    const commandLine = readCommandLine(reader.pid);
    let session: PluginSession | null = null;
    try {
        const memory = emulated
            ? emulated.attach(processMemoryOf(reader), commandLine, {
                  memPath: `/proc/${reader.pid}/mem`,
              })
            : gameMemoryOf(reader, commandLine);
        session = memory ? plugin.createSession(memory) : null;
    } finally {
        if (!session) reader.close();
    }
    const started: PluginSession | null = session;
    if (!started) return null;
    return {
        poll: () => started.poll(),
        close: () => {
            try {
                started.close();
            } finally {
                reader.close();
            }
        },
    };
}
