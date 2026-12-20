import createDebug from 'debug';
import {
    currentOs,
    PLATFORMS,
    processesOf,
    processMemoryOf,
    type ConsoleImage,
    type ConsoleMemory,
    type Os,
    type Platform,
    type ProcessMemory,
} from '@gameslate/sources';
import { argumentsAsPaths } from './process-match.js';

/*
 * A console game the launch wrapper started that no plugin reads stays quiet in the app (an
 * emulator runs many games), but its launch log says what the core made of it: which game, and
 * whether its RAM was found. That is the first thing a plugin for a new game or console needs to
 * know, before there is a plugin to attach. It runs only while the log is on
 * (the launchers turn it on; Steam's launch option doesn't), as the log is all it produces.
 */

const log = createDebug('gameslate:unclaimed');

/** An emulator process's memory, as a platform attaches to it, and how to let go of it. */
export interface OpenedProcess {
    mem: ProcessMemory;
    memPath: string;
    commandLine: readonly string[];
    close(): void;
}

/** What the check reads, replaced in tests. */
export interface UnclaimedConsoleDeps {
    /** whether the log is on: nothing is read while it's off */
    enabled(): boolean;
    say(line: string): void;
    platforms: readonly Platform[];
    /** the process's arguments, as paths resolved against its own working directory */
    argumentsOf(pid: number): readonly string[];
    /** null when the process can't be read (gone, or not ours) */
    open(pid: number): OpenedProcess | null;
}

/** The process opened for reading, or null when the OS refused. What is asked of the OS after the
 * open (Windows' open holds a handle) never leaves the handle open when it throws. */
export function openProcess(pid: number, os: Os = currentOs()): OpenedProcess | null {
    const processes = processesOf(os);
    const reader = processes.openMemory(pid);
    if ('refused' in reader) return null;
    try {
        return {
            mem: processMemoryOf(reader),
            memPath: processes.memoryFile(pid),
            commandLine: processes.commandLine(pid),
            close: () => reader.close(),
        };
    } catch (e) {
        reader.close();
        throw e;
    }
}

const NODE_DEPS: UnclaimedConsoleDeps = {
    enabled: () => log.enabled,
    say: line => log(line),
    platforms: PLATFORMS,
    argumentsOf: argumentsAsPaths,
    open: openProcess,
};

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Says, once per game, what the core found of a console game no plugin claimed. */
export class UnclaimedConsoles {
    /* processes whose game was said */
    private readonly settledPids = new Set<number>();
    /* games whose RAM was found or given up on: their other processes (an emulator's launcher,
     * such as an AppImage runtime, carrying the game on its command line beside the process
     * holding the RAM) aren't searched too */
    private readonly settledGames = new Set<string>();
    private readonly identified = new Set<string>();

    constructor(private readonly deps: UnclaimedConsoleDeps = NODE_DEPS) {}

    /** One look at `pid`, a process the wrapper launched that no plugin claimed. */
    check(pid: number): void {
        if (!this.deps.enabled() || this.settledPids.has(pid)) return;
        /* a process with no game is looked at again: it may not have exec'd the emulator yet */
        const image = this.imageOf(pid);
        if (!image) return;
        if (this.settledGames.has(image.buildId)) {
            this.settledPids.add(pid);
            return;
        }
        const what = `${image.platform.label} game ${image.buildId}`;
        if (!this.identified.has(image.buildId)) {
            this.identified.add(image.buildId);
            this.deps.say(`${what} is running; no plugin reads it`);
        }
        const opened = this.deps.open(pid);
        if (!opened) return;
        let memory: ConsoleMemory | null;
        try {
            memory = image.attach(opened.mem, opened.commandLine, { memPath: opened.memPath });
        } catch (e) {
            /* Recovered: a console whose memory can't be attached is settled with the reason said,
             * and not attached */
            this.settle(pid, image, `${what}: its RAM wasn't found (PID ${pid}): ${messageOf(e)}`);
            return;
        } finally {
            opened.close();
        }
        if (memory) this.settle(pid, image, `${what}: its RAM was found (PID ${pid})`);
    }

    private settle(pid: number, image: ConsoleImage, line: string): void {
        this.settledPids.add(pid);
        this.settledGames.add(image.buildId);
        this.deps.say(line);
    }

    /* The first platform's game on its command line. A process gone or not ours (a setuid
     * helper) has none to read, and a game whose files can't be read was already said by the
     * match (matchConsole): neither may throw out of the wrapper's timer. */
    private imageOf(pid: number): ConsoleImage | null {
        try {
            const args = this.deps.argumentsOf(pid);
            for (const platform of this.deps.platforms) {
                const image = platform.identify(args, pid);
                if (image) return image;
            }
        } catch {
            /* Recovered: a process that is gone or not ours, or whose game can't be identified,
             * yields null; unreadable games are said by the match (matchConsole) */
            return null;
        }
        return null;
    }
}
