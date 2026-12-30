import fs from 'node:fs';
import path from 'node:path';
import { parseElfFile, type ElfSymbol } from '../../elf.js';
import { loadedBuildId } from '../../loaded-build.js';
import type { LoadedModule, MemoryMapping, MemoryReader } from '../../memory.js';
import { parsePeFile } from '../../pe.js';
import type { MemoryRegion, SharedMapping } from '../../platforms/common/console-memory.js';
import type { MappedPeExecutable } from '../os.js';
import { guard } from '@mabelguide/sdk';

/* Reading another process on Linux: /proc/<pid>/maps for its regions, /proc/<pid>/mem for its
 * bytes, /proc/<pid>/exe for its program (Wine's PE images are found in its maps). */

/* A `rw-s` mapping of a file (inode 0 is anonymous shared memory, with no file to alias). */
function sharedMappingOf(
    line: string,
    parts: readonly string[],
    pathname: string,
): SharedMapping | undefined {
    const [, perms, offsetHex, dev, inode] = parts;
    if (!perms?.includes('s') || inode === '0') return undefined;
    guard(
        offsetHex && dev && inode && /^[0-9a-fA-F]+$/.test(offsetHex),
        `a shared mapping in /proc/<pid>/maps without its offset or file: ${line}`,
    );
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
    const privateAnonymous = perms.includes('p') && pathname === '' && parts[4] === '0';
    return {
        ...(privateAnonymous ? { privateAnonymous } : {}),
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
        .map(m => ({
            start: m.start,
            end: m.end,
            ...(m.shared ? { shared: m.shared } : {}),
            ...(m.privateAnonymous ? { privateAnonymous: true } : {}),
        }));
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

/* The ways /proc/<pid>/... fails for a process that exited (ENOENT, ESRCH) or isn't ours (EACCES,
 * EPERM). Anything else (a malformed maps line, an I/O error) is a bug or a fault to show. */
function isGoneOrNotOurs(e: unknown): boolean {
    const code = e instanceof Error && 'code' in e ? e.code : undefined;
    return code === 'ENOENT' || code === 'ESRCH' || code === 'EACCES' || code === 'EPERM';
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
        } catch (e) {
            if (!isGoneOrNotOurs(e)) throw e;
            /* Recovered: a process that exited or isn't ours (its /proc files can't be read) has no build to attach to; any other failure is thrown. */
            return null;
        }
    }

    refreshMappings(): void {
        try {
            const mapsText = fs.readFileSync(`/proc/${this.pid}/maps`, 'utf8');
            this.mappings = parseProcMaps(mapsText);
        } catch (e) {
            if (!isGoneOrNotOurs(e)) throw e;
            /* Recovered: the process exited, so keep the old mappings; reads now fail and the session ends. */
        }
    }

    isValidRange(address: bigint, byteLength: number): boolean {
        if (address < 0x10000n || byteLength <= 0) return false;
        const end = address + BigInt(byteLength);
        /* the kernel lists mappings in address order, none over another, and a Unity game has a
         * thousand: halve to the last that starts at or before the address */
        let low = 0;
        let high = this.mappings.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            const m = this.mappings[middle];
            if (m && m.start <= address) low = middle + 1;
            else high = middle;
        }
        const holds = this.mappings[low - 1];
        return holds !== undefined && holds.readable && end <= holds.end;
    }

    findModule(name: string): LoadedModule | null {
        const first = this.mappings.find(
            m => path.basename(m.pathname.replace(/ \(deleted\)$/, '')) === name,
        );
        if (!first) return null;
        const base = first.start;
        return {
            base,
            build: loadedBuildId((at, length) => this.read(base + BigInt(at), length)),
        };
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
            /* Recovered: a failed read of the game's memory is an unreadable address, null (the Memory contract). */
            return null;
        }
    }

    running(): boolean {
        return fs.existsSync(`/proc/${this.pid}`);
    }

    close(): void {
        if (this.fd !== null) {
            try {
                fs.closeSync(this.fd);
            } catch {
                /* Recovered: the process exited; /proc/<pid>/mem is already gone. */
            }
            this.fd = null;
        }
    }
}
