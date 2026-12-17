import { Bytes, type GameState } from '@gameslate/sdk';
import type { GamePlugin } from '@gameslate/sdk/plugin';
import type { ConsoleMemory } from './console-memory.js';
import { NetcmdTry, NetcmdUnansweredError, type NetcmdRam, type RamLink } from './netcmd-link.js';
import { NetcmdSnapshot, type RamMark } from './netcmd-snapshot.js';
import { monotonicMs } from '../../clock.js';

/*
 * A console's RAM read through RetroArch's network commands, as a plugin reads it: synchronous
 * reads of a snapshot fetched before each poll (NETCMD-07), the console's own addresses turned
 * into RAM offsets by its platform. Which game is in RAM is told by a mark: code of the game's
 * own at the place it loads to, read in every burst (NETCMD-10).
 */

/** How a console's RAM is read over network commands: what its platform says. */
export interface NetcmdConsole {
    /** where its RAM may answer, tried in order (NETCMD-09) */
    readonly rams: readonly NetcmdRam[];
    readonly byteOrder: 'big' | 'little';
    /** for messages: "PlayStation" */
    readonly label: string;
    /** what serves its RAM, for messages: "RetroArch's core", "DuckStation" */
    readonly via: string;
    /** a console address as an offset into RAM, or null outside it */
    ramOffset(address: bigint, byteLength: number): number | null;
}

/** How many times a sample fetches and polls before it gives up (NETCMD-07). */
export const NETCMD_ROUNDS = 4;
/** How long a sample may take, all rounds and tries, before it gives up. */
export const NETCMD_SAMPLE_BUDGET_MS = 1000;

/** Opens a link to the emulator's RAM on this machine: a try's own socket to RetroArch, or a
 * view of the connection to DuckStation's GDB server (replaced in tests). */
export type OpenTry = () => Promise<RamLink>;

export const openTryOn =
    (port: number): OpenTry =>
    () =>
        NetcmdTry.open(port);

/** RAM no longer holds the game: its mark changed, or the core has no memory there now. */
export class NetcmdGameGoneError extends Error {}

/** RetroArch answers, but none of the console's RAM places does (NETCMD-09). */
export class NetcmdNoRamError extends Error {}

/* One read through its own try: its bytes, or null when the core has no memory there. */
async function readOnce(open: OpenTry, ram: NetcmdRam, offset: number, length: number) {
    const link = await open();
    try {
        const [reply] = await link.burst(ram, [{ offset, length }]);
        return reply?.kind === 'bytes' ? reply.bytes : null;
    } finally {
        link.close();
    }
}

/* Whether every byte a read may ask for answers: RAM's first and last bytes and both sides of
 * each seam. A core whose region is smaller than the console's RAM would otherwise have 1.22.2's
 * READ_CORE_RAM read past it into RetroArch's own memory (NETCMD-09). */
async function answersThroughout(open: OpenTry, ram: NetcmdRam): Promise<boolean> {
    const offsets = [0, ram.bytes - 1, ...(ram.seams ?? []).flatMap(at => [at - 1, at])];
    for (const offset of offsets) {
        if ((await readOnce(open, ram, offset, 1)) === null) return false;
    }
    return true;
}

/**
 * Where the console's RAM answers: the first of its places whose command answers throughout.
 * Throws, naming the console, when the core answers none (NETCMD-09); RetroArch not answering at
 * all throws NetcmdUnansweredError.
 */
export async function findNetcmdRam(open: OpenTry, console_: NetcmdConsole): Promise<NetcmdRam> {
    for (const ram of console_.rams) {
        let answered: boolean;
        try {
            answered = await answersThroughout(open, ram);
        } catch (e) {
            /* READ_CORE_RAM is missing from RetroArch builds without achievements: no answer */
            if (e instanceof NetcmdUnansweredError && ram !== console_.rams[0]) continue;
            throw e;
        }
        if (answered) return ram;
    }
    throw new NetcmdNoRamError(`${console_.via} gives GameSlate no ${console_.label} RAM`);
}

/** The first of `marks` RAM holds, or undefined when it holds none (NETCMD-10). */
export async function findHeldMark(
    open: OpenTry,
    ram: NetcmdRam,
    marks: readonly RamMark[],
): Promise<RamMark | undefined> {
    for (const mark of marks) {
        const found = await readOnce(open, ram, mark.offset, mark.bytes.length);
        if (found?.every((b, i) => b === mark.bytes[i])) return mark;
    }
    return undefined;
}

/** A console's RAM over network commands: what the plugin reads, and the sampling around it. */
export interface NetcmdMemory extends ConsoleMemory {
    /** fetches, then runs `poll` on the copy (NETCMD-07) */
    sample(poll: () => GameState | null): Promise<GameState | null>;
    close(): void;
}

/** The console's RAM over network commands, as the plugin reads it. */
export class NetcmdConsoleMemory implements NetcmdMemory {
    readonly commandLine: readonly string[] = [];
    readonly moduleBase = 0n;
    readonly byteOrder: 'big' | 'little';
    readonly buildId: string;
    private readonly snapshot: NetcmdSnapshot;
    private readonly open: OpenTry;
    private readonly console_: NetcmdConsole;
    private readonly now: () => number;

    constructor(opts: {
        open: OpenTry;
        ram: NetcmdRam;
        console: NetcmdConsole;
        buildId: string;
        /** the game's code RAM was found holding */
        mark: RamMark;
        /** the clock the sample budget is kept by (milliseconds, monotonic by default); a test
         * passes its own */
        now?: () => number;
    }) {
        this.open = opts.open;
        this.console_ = opts.console;
        this.buildId = opts.buildId;
        this.now = opts.now ?? monotonicMs;
        this.byteOrder = opts.console.byteOrder;
        this.snapshot = new NetcmdSnapshot(opts.ram, opts.mark);
    }

    read(address: bigint, byteLength: number): Bytes | null {
        const offset = this.console_.ramOffset(address, byteLength);
        if (offset === null) return null;
        const bytes = this.snapshot.read(offset, byteLength);
        return bytes ? new Bytes(bytes) : null;
    }

    isValidRange(address: bigint, byteLength: number): boolean {
        return this.console_.ramOffset(address, byteLength) !== null;
    }

    resolveSymbol(): bigint | null {
        return null;
    }

    refreshMappings(): void {
        /* RetroArch serves the console's RAM; there are no mappings to read again */
    }

    /**
     * A sample: fetch, poll on the copy, and again while a read missed or the copy tore, up to
     * NETCMD_ROUNDS times within NETCMD_SAMPLE_BUDGET_MS; null when none completed. Throws
     * NetcmdGameGoneError when RAM no longer holds the game.
     */
    async sample(poll: () => GameState | null): Promise<GameState | null> {
        const startedAt = this.now();
        for (let round = 0; round < NETCMD_ROUNDS; round++) {
            if (round > 0 && this.now() - startedAt >= NETCMD_SAMPLE_BUDGET_MS) return null;
            const fetched = await this.snapshot.fetch(this.open);
            if (fetched === 'gone') {
                throw new NetcmdGameGoneError(
                    `${this.console_.via} no longer holds the game's code in RAM`,
                );
            }
            if (fetched === 'torn') continue;
            this.snapshot.beginPoll();
            let state: GameState | null = null;
            let result: 'complete' | 'missed' = 'missed';
            try {
                state = poll();
            } finally {
                /* a plugin that threw still read what it read */
                result = this.snapshot.endPoll();
            }
            if (result === 'complete') return state;
        }
        return null;
    }

    close(): void {
        this.snapshot.close();
    }
}

/** A plugin's session over network commands: each poll fetches before it reads. */
export interface NetcmdSession {
    poll(): Promise<GameState | null>;
    close(): void;
}

/** `plugin`'s session on `memory`; null when the plugin declines it. */
export function openNetcmdSession(plugin: GamePlugin, memory: NetcmdMemory): NetcmdSession | null {
    const session = plugin.createSession(memory);
    if (!session) {
        memory.close();
        return null;
    }
    return {
        poll: () => memory.sample(() => session.poll()),
        close: () => {
            try {
                session.close();
            } finally {
                memory.close();
            }
        },
    };
}
