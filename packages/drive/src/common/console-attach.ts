import path from 'node:path';
import type { Bytes } from '@gameslate/sdk';
import {
    currentOs,
    PLATFORMS,
    processesOf,
    processMemoryOf,
    type ConsoleImage,
    type ConsoleMemory,
    type Platform,
} from '@gameslate/sources';
import { guard } from '@gameslate/sdk';

/* RAM is searched for in the background: a few seconds the first time */
const ATTACH_TRIES = 120;
const ATTACH_RETRY_MS = 500;

/**
 * The console game an emulator runs, from its arguments (paths resolved against its working
 * directory): the first platform that finds its own image there, as the daemon matches
 * (docs/platforms.md). Throws when none does, naming the consoles tried.
 */
export function consoleImageOf(
    pid: number,
    args: readonly string[],
    platforms: readonly Platform[],
): ConsoleImage {
    for (const platform of platforms) {
        const image = platform.identify(args, pid);
        if (image) return image;
    }
    const tried = platforms.map(p => p.label).join(', ');
    throw new Error(`process ${pid} has no game for any console on its command line (${tried})`);
}

/** The emulated console's RAM in process `pid`, once the game has booted, and how to let go of
 * the process (its reader stays open while the memory is read). */
export async function openConsole(
    pid: number,
): Promise<{ memory: ConsoleMemory; close: () => void }> {
    /* relative paths are the emulator's own, not ours (`cd ~/roms && retroarch cc.cue`) */
    const processes = processesOf(currentOs());
    const cwd = processes.workingDirectory(pid);
    const commandLine = processes.commandLine(pid);
    const image = consoleImageOf(
        pid,
        commandLine.map(arg => path.resolve(cwd, arg)),
        PLATFORMS,
    );
    const reader = processes.openMemory(pid);
    guard(!('refused' in reader), `can't read process ${pid}`);
    /* as the daemon attaches (openPluginSession); each platform guards its own search against
     * what the rw-s collapse joins */
    const mem = processMemoryOf(reader);
    try {
        for (let i = 0; i < ATTACH_TRIES; i++) {
            const memory = image.attach(mem, commandLine, { memPath: processes.memoryFile(pid) });
            if (memory) return { memory, close: () => reader.close() };
            await new Promise(resolve => setTimeout(resolve, ATTACH_RETRY_MS));
        }
        throw new Error(`no emulated console RAM found in process ${pid} (has the game booted?)`);
    } catch (e) {
        reader.close();
        throw e;
    }
}

/** The emulated console's RAM in process `pid`, once the game has booted (for one command: the
 * reader closes when the process ends). */
export async function attachConsole(pid: number): Promise<ConsoleMemory> {
    return (await openConsole(pid)).memory;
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
