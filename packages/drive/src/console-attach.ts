import fs from 'node:fs';
import path from 'node:path';
import type { Bytes } from '@gameslate/sdk';
import {
    LinuxProcMemoryReader,
    readCommandLine,
    type ConsoleMemory,
    type ProcessMemory,
} from '@gameslate/sources';
import {
    discFromCommandLine,
    n64MemoryOf,
    psxMemoryOf,
    romFromCommandLine,
} from '@gameslate/sources/consoles';

/* RAM is searched for in the background: a few seconds the first time */
const ATTACH_TRIES = 120;
const ATTACH_RETRY_MS = 500;

type Search = (mem: ProcessMemory, memPath: string) => ConsoleMemory | null;

/* The console an emulator runs, from the game on its command line; PlayStation RAM mirrors are
 * told apart by their shared-mapping identity. */
function searchFor(
    pid: number,
    commandLine: readonly string[],
    args: readonly string[],
): { search: Search; shared: boolean } {
    const rom = romFromCommandLine(args);
    if (rom) {
        return {
            shared: false,
            search: (mem, memPath) => n64MemoryOf(mem, rom, commandLine, { memPath }),
        };
    }
    const disc = discFromCommandLine(args);
    if (disc) {
        return {
            shared: true,
            search: (mem, memPath) => psxMemoryOf(mem, disc, commandLine, { memPath }),
        };
    }
    throw new Error(`process ${pid} has no N64 ROM or PSX disc on its command line`);
}

/** The emulated console's RAM in process `pid`, once the game has booted. */
/** `frame` reads the N64's video registers and framebuffer: refuse another console's memory
 * rather than decode it as an N64 screen. */
export function n64Screen(memory: ConsoleMemory): ConsoleMemory {
    if (memory.byteOrder !== 'big') {
        throw new Error("frame reads an N64's screen, and this emulator isn't running an N64 game");
    }
    return memory;
}

export async function attachConsole(pid: number): Promise<ConsoleMemory> {
    /* relative paths are the emulator's own, not ours (`cd ~/roms && retroarch cc.cue`) */
    const cwd = fs.readlinkSync(`/proc/${pid}/cwd`);
    const commandLine = readCommandLine(pid);
    const { search, shared } = searchFor(
        pid,
        commandLine,
        commandLine.map(arg => path.resolve(cwd, arg)),
    );
    const reader = LinuxProcMemoryReader.open(pid);
    if (!reader) throw new Error(`can't read process ${pid}`);
    const mem = {
        regions: () => (shared ? reader.sharedReadableRegions() : reader.readableRegions()),
        read: (a: bigint, n: number) => reader.read(a, n),
    };
    try {
        for (let i = 0; i < ATTACH_TRIES; i++) {
            const memory = search(mem, `/proc/${pid}/mem`);
            if (memory) return memory;
            await new Promise(resolve => setTimeout(resolve, ATTACH_RETRY_MS));
        }
        throw new Error(`no emulated console RAM found in process ${pid} (has the game booted?)`);
    } catch (e) {
        reader.close();
        throw e;
    }
}

/** A peeked value, signed, in the console's byte order. */
export function peekValue(
    bytes: Bytes,
    size: 1 | 2 | 4,
    byteOrder: ConsoleMemory['byteOrder'],
): number {
    if (size === 1) return bytes.readInt8(0);
    if (byteOrder === 'little') return size === 2 ? bytes.readInt16LE(0) : bytes.readInt32LE(0);
    return size === 2 ? bytes.readInt16BE(0) : bytes.readInt32BE(0);
}
