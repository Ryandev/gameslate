import path from 'node:path';
import {
    GDB_DEFAULT_PORT,
    GdbClient,
    type ConsoleImage,
    monotonicMs,
    type NetcmdMemory,
    NETCMD_DEFAULT_PORT,
    NetcmdGameGoneError,
    NetcmdNoRamError,
    type NetcmdSession,
    NetcmdUnansweredError,
    GdbBackoffError,
    openNetcmdSession,
    type OpenTry,
    openTryOn,
    type Platform,
    PLATFORMS,
} from '@gameslate/sources';
import type { ProblemRecord } from '@gameslate/sdk';
import type { PinnedSource } from './build-pins.js';
import type { ImageHashes } from './image-hashes.js';
import {
    exposedPortWarning,
    portExposure,
    type PortExposure,
    type EmulatorId,
    type PortProtocol,
} from './netcmd-exposure.js';
import { matchConsole, type PluginMatch } from './process-match.js';
import type { GameSlateDaemon } from './server.js';

/*
 * The daemon's own reader for a game in an emulator that serves its RAM on this machine:
 * RetroArch through its network commands (docs/specs/netcmd.md), DuckStation through its GDB
 * server (docs/specs/duckstation.md). No launch wrapper and no /proc, so it works on Windows too.
 * On only when the player names the disc the emulator runs (NETCMD-11, DUCK-09).
 */

/** The gap between one sample's end and the next's start: the launch wrapper's rate
 * (NETCMD-13). Samples never overlap. */
export const NETCMD_POLL_MS = 200;
/** how often RetroArch is looked for while nothing streams */
export const LOOK_INTERVAL_MS = 1200;
/* samples in a row that may fail before the game is taken as stopped (NETCMD-14) */
const FAILED_SAMPLES = 3;

/** An emulator the daemon reads this way, and how. */
export interface LinkedEmulator {
    readonly id: EmulatorId;
    /** for messages: "RetroArch's network commands" */
    readonly via: string;
    readonly defaultPort: number;
    readonly protocol: PortProtocol;
    /** The console's RAM in this emulator, or undefined when its platform isn't read this way. */
    attachOf(image: ConsoleImage): ((open: OpenTry) => Promise<NetcmdMemory | null>) | undefined;
    /** How a link to it is opened on `port`, and closed when the reader stops. */
    linkOn(port: number): { open: OpenTry; close: () => void };
}

export const RETROARCH: LinkedEmulator = {
    id: 'retroarch',
    via: "RetroArch's network commands",
    defaultPort: NETCMD_DEFAULT_PORT,
    protocol: 'udp',
    attachOf: image => image.attachOverNetcmd?.bind(image),
    linkOn: port => ({ open: openTryOn(port), close: () => undefined }),
};

/* DuckStation emulates only the PlayStation, so its GDB client keeps to the PlayStation's RAM
 * (psx-gdb.ts); a console another GDB-serving emulator brings would move the framing to
 * platforms/common/ and take its RAM window from its platform. */
export const DUCKSTATION: LinkedEmulator = {
    id: 'duckstation',
    via: "DuckStation's GDB server",
    defaultPort: GDB_DEFAULT_PORT,
    protocol: 'tcp',
    attachOf: image => image.attachOverGdb?.bind(image),
    linkOn: port => {
        const client = new GdbClient(port);
        return { open: () => client.open(), close: () => client.close() };
    },
};

const EMULATORS: Readonly<Record<EmulatorId, LinkedEmulator>> = {
    retroarch: RETROARCH,
    duckstation: DUCKSTATION,
};

const isEmulatorId = (text: string): text is EmulatorId => Object.hasOwn(EMULATORS, text);

/** What the daemon is told to read: the disc, the emulator and its port. */
export interface NetcmdSettings {
    disc: string;
    emulator: LinkedEmulator;
    port: number;
}

/** The player's settings (`GAMESLATE_NETCMD_DISC`, `GAMESLATE_NETCMD_EMULATOR`,
 * `GAMESLATE_NETCMD_PORT`); null when no disc is named. An emulator GameSlate doesn't read this
 * way, or a port that isn't one, throws: a reader that silently isn't there helps nobody. */
export function netcmdSettings(env: NodeJS.ProcessEnv): NetcmdSettings | null {
    const disc = env.GAMESLATE_NETCMD_DISC;
    if (!disc) return null;
    const emulatorText = env.GAMESLATE_NETCMD_EMULATOR;
    const emulator =
        emulatorText === undefined || emulatorText === ''
            ? RETROARCH
            : isEmulatorId(emulatorText)
              ? EMULATORS[emulatorText]
              : undefined;
    if (!emulator) {
        throw new Error(
            `GAMESLATE_NETCMD_EMULATOR=${emulatorText} isn't one GameSlate reads (${Object.keys(EMULATORS).join(', ')})`,
        );
    }
    const portText = env.GAMESLATE_NETCMD_PORT;
    const port =
        portText === undefined || portText === '' ? emulator.defaultPort : Number(portText);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`GAMESLATE_NETCMD_PORT=${portText} isn't a port`);
    }
    return { disc: path.resolve(disc), emulator, port };
}

type Daemon = Pick<
    GameSlateDaemon,
    | 'hasIpcBridge'
    | 'hasUnintroducedWrapper'
    | 'reportUnsupported'
    | 'ingestGameState'
    | 'ingestGameStopped'
>;

interface Streaming {
    plugin: PinnedSource;
    session: NetcmdSession;
    failures: number;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class NetcmdAttach {
    private streaming: Streaming | null = null;
    private lookedAt = -Infinity;
    private notice: string | null = null;
    private lastLogged: string | null = null;
    private readonly open: OpenTry;
    private readonly closeLink: () => void;

    constructor(
        private readonly daemon: Daemon,
        private plugins: readonly PinnedSource[],
        private readonly host: {
            settings: NetcmdSettings;
            hashes: ImageHashes;
            log: (line: string) => void;
            now?: () => number;
            open?: OpenTry;
            platforms?: readonly Platform[];
            exposure?: (port: number, protocol: PortProtocol) => Promise<PortExposure>;
            /** a game that couldn't be read, as a problem record (REPORTS-19) */
            onProblem?: (record: ProblemRecord) => void;
        },
    ) {
        const link = host.open
            ? { open: host.open, close: () => undefined }
            : host.settings.emulator.linkOn(host.settings.port);
        this.open = link.open;
        this.closeLink = link.close;
    }

    /** for messages: "RetroArch's network commands" */
    get via(): string {
        return this.host.settings.emulator.via;
    }

    /** The sources it may read with (the cog's switches); stops one switched off. */
    setPlugins(plugins: readonly PinnedSource[]): void {
        this.plugins = plugins;
        if (this.streaming && !plugins.includes(this.streaming.plugin)) this.stop('stopped');
    }

    /** Stops reading when a launch wrapper connects (NETCMD-15): its game is its own, so the
     * screens aren't told this one stopped. Called before the wrapper's first message. */
    wrapperConnected(): void {
        this.stop('handed-over');
    }

    /** One step: a sample while a game streams, else a look for one. Run one at a time. */
    async tick(): Promise<void> {
        if (this.daemon.hasIpcBridge() || this.daemon.hasUnintroducedWrapper()) {
            return this.stop('handed-over');
        }
        if (this.streaming) return this.sample(this.streaming);
        if (this.now() - this.lookedAt < LOOK_INTERVAL_MS) return;
        this.lookedAt = this.now();
        await this.look();
    }

    close(): void {
        try {
            this.stop('stopped');
        } finally {
            this.closeLink();
        }
        this.say(null);
    }

    private now(): number {
        return (this.host.now ?? monotonicMs)();
    }

    /* Identifies the named disc and, when RetroArch holds its game, starts streaming. */
    private async look(): Promise<void> {
        const match = matchConsole(
            { args: [this.host.settings.disc] },
            this.plugins,
            this.host.platforms ?? PLATFORMS,
            this.host.hashes,
        );
        const image = match?.console;
        if (!match?.plugin || !image) {
            this.recordUnread(match);
            return this.say(match?.unsupportedDetail ?? null);
        }
        const { emulator } = this.host.settings;
        const attachOver = emulator.attachOf(image);
        if (!attachOver) {
            this.record('not-over-netcmd', image.platform.id);
            return this.say(`${image.platform.label} games aren't read through ${emulator.via}`);
        }
        const plugin = match.plugin;
        let memory: NetcmdMemory | null;
        try {
            memory = await attachOver(this.open);
        } catch (e) {
            return this.attachFailed(e, plugin.gameId, image.platform.id);
        }
        /* RetroArch on its BIOS screen, or running another game */
        if (!memory) return this.say(null);
        /* a wrapper came while RetroArch was asked */
        if (this.daemon.hasIpcBridge()) return memory.close();
        const session = openNetcmdSession(plugin, memory);
        if (!session) return;
        this.say(null);
        this.streaming = { plugin, session, failures: 0 };
        this.host.log(`Reading ${plugin.gameId} through ${emulator.via}`);
        await this.warnIfExposed();
    }

    private attachFailed(e: unknown, gameId: string, consoleId: string): void {
        /* the emulator not running, or its port off: expected, and said nowhere */
        if (e instanceof NetcmdUnansweredError) return this.say(null);
        /* a wait the reader chose after the emulator sent what it didn't ask for: said */
        if (e instanceof GdbBackoffError) return this.say(messageOf(e));
        /* the console's RAM not found is its own branch; anything else, reading failed */
        this.record(
            e instanceof NetcmdNoRamError ? 'memory-not-found' : 'attach-failed',
            consoleId,
        );
        return this.say(`${gameId}: ${messageOf(e)}`);
    }

    /* REPORTS-19: the reason is the branch that gave up, never the detail text; an image still
     * being hashed is passing, and records nothing */
    private recordUnread(match: PluginMatch | null): void {
        if (match === null) return this.record('no-plugin', undefined);
        const reason = match.unsupportedReason;
        if (reason === undefined || reason === 'checking') return;
        this.record(reason, match.platformId);
    }

    private record(
        reason: Extract<ProblemRecord, { source: 'reader' }>['reason'],
        consoleId: string | undefined,
    ): void {
        this.host.onProblem?.({
            source: 'reader',
            kind: 'game-not-identified',
            reason,
            ...(consoleId === undefined ? {} : { console: consoleId }),
        });
    }

    /* NETCMD-18, DUCK-11 */
    private async warnIfExposed(): Promise<void> {
        const { port, emulator } = this.host.settings;
        try {
            const exposure = await (this.host.exposure ?? portExposure)(port, emulator.protocol);
            if (exposure === 'network') {
                this.host.log(`[WARN] ${exposedPortWarning(emulator.id, port)}`);
            }
        } catch (e) {
            this.host.log(
                `Couldn't check where ${emulator.protocol.toUpperCase()} ${port} listens: ${messageOf(e)}`,
            );
        }
    }

    private async sample(s: Streaming): Promise<void> {
        let state: Awaited<ReturnType<NetcmdSession['poll']>>;
        try {
            state = await s.session.poll();
        } catch (e) {
            if (this.streaming !== s) return;
            if (e instanceof NetcmdGameGoneError) {
                this.host.log(`${s.plugin.gameId}: ${e.message}`);
                return this.stop('stopped');
            }
            this.logOnce(
                `Reading ${s.plugin.gameId} through ${this.host.settings.emulator.via} failed: ${messageOf(e)}`,
            );
            /* the emulator closed, or its replies stopped making sense */
            if (++s.failures >= FAILED_SAMPLES) this.stop('stopped');
            return;
        }
        /* stopped while it ran (a wrapper connected, the source switched off) */
        if (this.streaming !== s) return;
        s.failures = 0;
        if (state) {
            this.daemon.ingestGameState(
                s.plugin.gameId,
                s.plugin.stateSchemaVersion,
                s.plugin.capabilities,
                state,
            );
        }
    }

    private stop(why: 'stopped' | 'handed-over'): void {
        const s = this.streaming;
        if (!s) return;
        this.streaming = null;
        this.lookedAt = this.now();
        try {
            s.session.close();
        } finally {
            if (why === 'stopped') this.daemon.ingestGameStopped(s.plugin.gameId);
        }
    }

    /* Its own notice only: clearing never takes down another reader's. */
    private say(detail: string | null): void {
        if (detail === this.notice) return;
        this.notice = detail;
        this.daemon.reportUnsupported(detail);
    }

    private logOnce(line: string): void {
        if (line === this.lastLogged) return;
        this.lastLogged = line;
        this.host.log(line);
    }
}

/** Runs `attach` one step at a time, NETCMD_POLL_MS after each ends; returns the stop. */
export function runNetcmdAttach(attach: NetcmdAttach): () => void {
    let timer: NodeJS.Timeout | null = null;
    let stopped = false;
    const next = () => {
        if (stopped) return;
        timer = setTimeout(() => {
            attach.tick().then(next, e => {
                console.error(`Reading through ${attach.via}: ${messageOf(e)}`);
                next();
            });
        }, NETCMD_POLL_MS);
    };
    next();
    return () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        attach.close();
    };
}
