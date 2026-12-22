import crypto from 'node:crypto';
import os from 'node:os';
import { WebSocketServer, type WebSocket } from 'ws';
import {
    diffGameState,
    type DiscStatus,
    type GameCapability,
    type GameManifest,
    type GameState,
    type NetworkAccessResponse,
    type PairingView,
    type ServerWsMessage,
    type SessionEvent,
} from '@gameslate/sdk';
import { accessPolicy, type AccessPolicy } from './network/access.js';
import { GameObjectiveRules, loadGameObjectives } from './pack/game-objectives.js';
import { serveOn, type HttpContext } from './http/http-routes.js';
import { LaunchWrapperIpc, type WrapperMessage } from './ipc-server.js';
import type { KnownWrapper } from './attach/launch-descent.js';
import { clearOnEntry, locationIn, newLiveSession, stopLiveGame } from './live-session.js';
import { daemonNetwork, type NetworkAccess } from './network/network-access.js';
import { daemonPairing, MIGRATED_NOTICE, type Pairing } from './pairing/pairing.js';
import type { PcNames } from './tls/https-service.js';
import { NO_MISSION_LABELS } from './pack/mission-labels.js';
import { PackCatalog } from './pack/pack-views.js';
import type { PluginControl } from './plugins/control.js';
import { ReadingNow } from './attach/reading-now.js';
import { ReadingBlocks } from './attach/reading-blocks.js';
import { retiredLlmConfigNotice } from './config/retired-llm-config.js';
import { PlayerStore, sessionReader, type KeptUnder } from './player/player-store.js';
import { holdActorGap, type ActorField } from './pack/actor-gap.js';
import { PlayerProgress } from './player/player-progress.js';
import {
    broadcastChangedViews,
    unsentViewsSchedule,
    type ViewsSchedule,
    type ViewsTarget,
} from './pack/views.js';
import { broadcastTo, closeAllClients, startHeartbeat, type WsHost } from './http/ws-session.js';
import { wallClockMs } from '@gameslate/sources';
import type { ProblemLog } from './problems/problem-log.js';
import { ReadingStoppedState } from './reading-stopped.js';
import { GuideRoutes } from './guides/guide-routes.js';
import type { FetchFn } from './install/fetch-plugin.js';
import type { ProblemRoutes } from './problems/problem-routes.js';
import { UpdateRoutes } from './updates/update-routes.js';
import { daemonUninstall, type UninstallRoutes } from './cli/uninstall.js';

export interface DaemonOptions {
    port: number;
    webDistDir: string;
    localAssetsDir?: string;
    installedRoot?: string;
    configDir: string;
    /* null: the OS has no endpoint (OSDIR-05) */
    ipcSocketPath: string | null;
    /** Host names to answer to besides this machine's own (`GAMESLATE_ALLOWED_HOSTS`). */
    extraHosts?: readonly string[];
    /** "Let other devices on this network connect": as saved (config.json), and whether the
     * service keeps it on (`GAMESLATE_NETWORK_ACCESS`). Required: a start that forgot the
     * service's setting would lock the gaming PC's phones out (NETWORK-08). */
    network: { saved: boolean; fixed: boolean };
    /** the mDNS responder (a test's stand-in records its starts and stops) */
    startMdns?: (fqdn: string, getIp: () => string | null) => () => void;
    /** the PC's https name and address (a test's stand-in for `daemonHttps`'s) */
    pcNames?: () => Promise<PcNames>;
    /** how the PC asks a guide's site whether it can be framed: the public-only fetch (a test's
     * stand-in answers); absent, a saved guide's check is `unknown` */
    guideFetch?: FetchFn;
}

/*
 * The largest frame a screen may send. Frames are parsed before auth, from any device on the
 * Wi-Fi; ws's default (100 MiB) let one frame grow the daemon by its size. A screen's largest
 * message is a trail of waypoints, tens of KB.
 */
export const MAX_CLIENT_FRAME_BYTES = 1024 * 1024;

export class GameSlateDaemon {
    private readonly opts: DaemonOptions;
    private readonly policy: AccessPolicy;
    private readonly store: PlayerStore;
    private readonly guides: GuideRoutes;
    private readonly live = newLiveSession();
    /** the game whose plugin failed a read (REPORTS-25), told to every screen */
    readonly reading = new ReadingStoppedState(
        () => (this.pluginControl?.manifests() ?? []).map(p => p.manifest),
        stopped => {
            this.live.readingStopped = stopped;
            this.broadcast({ type: 'game:reading', stopped });
        },
    );

    private readonly progress = new PlayerProgress();
    /* Actor lists absent for one sample, shown from the sample before (actor-gap.ts) */
    private readonly actorGap = new Set<ActorField>();

    private readonly wss = new WebSocketServer({
        noServer: true,
        maxPayload: MAX_CLIENT_FRAME_BYTES,
    });
    private readonly network: NetworkAccess;
    /** the devices that may change what the PC runs or reads (docs/specs/pairing.md) */
    readonly pairing: Pairing;
    private readonly ipc: LaunchWrapperIpc;
    private bridgeStateEnricher: ((gameId: string, state: GameState) => GameState) | null = null;
    private wrapperListener: (() => void) | null = null;
    private packs = new PackCatalog([], [], NO_MISSION_LABELS, new Map());
    private keptUnder: KeptUnder = { notKept: 'no game has streamed' };
    private registry: ReadonlyMap<string, string> = new Map();
    private registryManifests: ReadonlyMap<string, GameManifest> = new Map();
    private readonly objectiveRules = new GameObjectiveRules(
        gameId =>
            loadGameObjectives(
                this.registryManifests.get(gameId),
                this.opts.localAssetsDir,
                gameId,
                line => console.error(line),
            ),
        gameId => this.packs.findCatalogue(gameId),
    );
    private pluginControl: PluginControl | null = null;
    /** what the readers are reading now (SETTINGS-71) */
    readonly readingNow = new ReadingNow(wallClockMs);
    private problems: { routes: ProblemRoutes; log: ProblemLog } | null = null;
    private discStatus: () => DiscStatus | null = () => null;
    /** Settings → Updates' routes (docs/specs/updates.md); the tester's build gives its updater. */
    updates = new UpdateRoutes(null);
    /** Settings → Uninstall GameSlate (docs/specs/uninstall.md, its exit code hold UNINSTALL-06) */
    readonly uninstall: UninstallRoutes;
    private readonly viewsSchedule: ViewsSchedule = unsentViewsSchedule();
    private heartbeatTimer: NodeJS.Timeout | null = null;
    private clients = new Set<WebSocket>();

    /* Both route through `this.broadcast` at call time, so a test's spy on it sees every frame. */
    private readonly wsHost: WsHost;
    private readonly viewsTarget: ViewsTarget;

    /** A running game that can't be read (or null when none): shown to the player, not hidden. */
    reportUnsupported(detail: string | null): void {
        if (detail === this.live.unsupportedBuild) return;
        this.live.unsupportedBuild = detail;
        this.broadcast({ type: 'game:unsupported', detail });
    }

    /** The game streaming now, or null. */
    activeGame = (): string | null => this.live.activeGameId;

    /** The place the player is in now in `gameId`, when that game is the one streaming. */
    locationOf = (gameId: string): string | null => locationIn(this.live, gameId);

    hasIpcBridge(): boolean {
        return this.ipc.hasBridge();
    }

    /** The launch wrappers connected now, whose descendants alone may be read. */
    launchWrappers(): KnownWrapper[] {
        return this.ipc.wrappers();
    }

    hasUnintroducedWrapper(): boolean {
        return this.ipc.hasUnintroduced();
    }

    /** The cog's plugin switches and extraction jobs (/api/plugins, /api/jobs). */
    /** what the player blocked: the daemon asks the file itself from its first state on, so no game
     * is read in the window before the plugin control is wired in (SETTINGS-74, 78) */
    private readonly blocks: Pick<ReadingBlocks, 'gameRefused'>;
    private gameBlocked = (gameId: string) => this.blocks.gameRefused(gameId);

    setPluginControl(control: PluginControl): void {
        this.pluginControl = control;
    }

    /** Where /api/disc reads the game disc's status (DISC-02..05). */
    setDiscStatus(read: () => DiscStatus | null): void {
        this.discStatus = read;
    }

    /** The problem records and their routes (docs/specs/reports.md); a wrapper's
     * `bridge:problem` goes in the log. */
    setProblems(problems: { routes: ProblemRoutes; log: ProblemLog }): void {
        this.problems = problems;
    }

    /** Tells every screen to reload a game's local assets (an extraction job wrote new ones). */
    announceAssetsUpdated(gameId: string): void {
        this.objectiveRules.forget(gameId);
        this.broadcast({ type: 'assets:updated', gameId });
    }

    /** Where each game's registry data is (its plugin's `registry/` folder, plugin-loader.ts), and
     * its manifest as the loader checked it. */
    setRegistry(
        registry: ReadonlyMap<string, string>,
        manifests: ReadonlyMap<string, GameManifest>,
    ): void {
        this.registry = registry;
        this.registryManifests = manifests;
        this.objectiveRules.forgetAll();
    }

    /** The loaded plugins' packs: served to the web app, and their views run over the live state. */
    setPacks(packs: PackCatalog): void {
        this.packs = packs;
        if (!this.live.activeGameId) this.store.reportStaleSession(packs);
    }

    /** Told of every launch-wrapper message before it's handled (NETCMD-15). */
    onWrapperMessage(fn: (() => void) | null): void {
        this.wrapperListener = fn;
    }

    setBridgeStateEnricher(fn: ((gameId: string, state: GameState) => GameState) | null): void {
        this.bridgeStateEnricher = fn;
    }

    constructor(opts: DaemonOptions) {
        this.opts = opts;
        this.blocks = new ReadingBlocks(opts.configDir, line => console.error(line));
        this.policy = accessPolicy(os.hostname(), opts.extraHosts, () => this.network.httpsName);
        this.store = new PlayerStore(opts.configDir);
        this.guides = new GuideRoutes(this.store, opts.guideFetch, undefined, () =>
            this.broadcast({ type: 'guides:changed' }),
        );
        this.uninstall = daemonUninstall(opts);
        this.ipc = new LaunchWrapperIpc(opts.ipcSocketPath, {
            onMessage: msg => this.handleIpcMessage(msg),
            onGameGone: gameId => this.ingestGameStopped(gameId),
        });
        this.wsHost = {
            live: this.live,
            clients: this.clients,
            policy: this.policy,
            store: this.store,
            packs: () => this.packs,
            broadcast: msg => this.broadcast(msg),
        };
        this.viewsTarget = {
            packs: () => this.packs,
            stateOf: gameId => (this.live.activeGameId === gameId ? this.live.currentState : null),
            broadcast: msg => this.broadcast(msg),
        };
        this.pairing = daemonPairing(opts.configDir, () => this.network);
        const serving = { network: () => this.network, wss: this.wss, ws: this.wsHost };
        this.network = daemonNetwork(opts, {
            serve: server => serveOn(server, { ...serving, context: () => this.httpContext() }),
            mdnsFqdn: this.policy.mdnsFqdn,
        });
    }

    get port(): number {
        return this.network.port;
    }

    /** Whether other devices on the network may connect now (NETWORK-01). */
    get lanAccess(): boolean {
        return this.network.isOn;
    }

    /** Where it stands, as the PC's own page sees it: the start-up lines' (PAIRING-20). */
    standing(): { network: NetworkAccessResponse; pairing: PairingView } {
        return { network: this.network.viewForPc(), pairing: this.pairing.viewFor({ kind: 'pc' }) };
    }

    async start(): Promise<void> {
        /* before anything listens, and a file that can't be written stops the start (PAIRING-66) */
        if (this.pairing.migrateToFirstDevice()) console.warn(MIGRATED_NOTICE);

        /* the fixed port (:4310), never another on EADDRINUSE (C2); the addresses by the
         * network switch, and mDNS only while it's on */
        await this.network.start();

        /* The Unix socket launch wrappers stream over (C5); listens on nothing without one. */
        await this.ipc.start();

        const llmNotice = retiredLlmConfigNotice(this.opts.configDir);
        if (llmNotice) console.warn(llmNotice);

        this.heartbeatTimer = startHeartbeat(this.wsHost);
    }

    async stop(): Promise<void> {
        if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
        if (this.viewsSchedule.timer) clearTimeout(this.viewsSchedule.timer);
        this.broadcast({ type: 'daemon:shutdown', timestamp: wallClockMs() });
        closeAllClients(this.clients);
        await this.ipc.stop();
        await this.network.close();
    }

    /** Read per request: packs, the registry and the plugin control change while running. */
    private httpContext(): HttpContext {
        return {
            policy: this.policy,
            webDistDir: this.opts.webDistDir,
            localAssetsDir: this.opts.localAssetsDir,
            packs: this.packs,
            registry: this.registry,
            pluginControl: this.pluginControl,
            problems: this.problems?.routes ?? null,
            guides: this.guides,
            updates: this.updates,
            uninstall: this.uninstall,
            activeGameId: this.live.activeGameId,
            seq: this.live.seq,
            disc: this.discStatus,
            network: this.network,
            https: this.network.httpsFacts(this.policy.hostname),
            pairing: this.pairing,
        };
    }

    /** Ingests a state sample read with the daemon's own loaded plugins. */
    ingestGameState(
        gameId: string,
        stateSchemaVersion: number,
        capabilities: GameCapability[],
        nextState: GameState,
    ): void {
        this.keptUnder = sessionReader(gameId, 'loaded', this.packs);
        this.ingestSample(gameId, stateSchemaVersion, capabilities, nextState);
    }

    /** One state sample, kept under `keptUnder`: for a wrapper's, the build it says read it. */
    private ingestSample(
        gameId: string,
        stateSchemaVersion: number,
        capabilities: GameCapability[],
        nextState: GameState,
    ): void {
        this.reading.clear(gameId);
        /* the daemon's answer holds where a wrapper's doesn't: a blocked game's state, from
         * whatever sends it, is dropped (SETTINGS-74) */
        if (this.gameBlocked(gameId)) return;
        const now = wallClockMs();
        const live = this.live;
        const prev = live.activeGameId === gameId ? live.currentState : null;
        const isNewGame = prev === null;
        const { sample, enters } = this.progress.admit(prev, nextState);
        const isNewLocation = !isNewGame && (prev.locationId !== nextState.locationId || enters);
        if (isNewGame || isNewLocation) {
            this.enterLocation(
                { gameId, stateSchemaVersion, capabilities, isNewGame, now },
                sample,
            );
            return;
        }
        const stabilizedState = holdActorGap(prev, sample, this.actorGap);
        this.progress.settle(
            {
                gameId,
                state: stabilizedState,
                now,
                rules: this.objectiveRules.of(gameId, stabilizedState),
            },
            event => this.emitSessionEvent(event),
        );

        const { patch, removed, discrete, live: liveChange } = diffGameState(prev, stabilizedState);
        if (!discrete && !liveChange) return;

        const baseSeq = live.seq;
        live.seq++;
        this.takeSample(gameId, stabilizedState, discrete);

        this.broadcast(
            {
                type: 'state:patch',
                sessionId: live.sessionId,
                seq: live.seq,
                baseSeq,
                timestamp: now,
                gameId,
                patch,
                ...(removed.length > 0 ? { removed } : {}),
            },
            !discrete, // live-only frames can drop on backpressure; a gap triggers a resync (H7)
        );
        broadcastChangedViews(this.viewsSchedule, this.viewsTarget, {
            gameId,
            state: stabilizedState,
            discrete,
        });
    }

    /** Shows the sample just admitted to screens that join, and keeps it as the last session when
     * the player played it; one before play keeps nothing (SHELL-28). */
    private takeSample(gameId: string, state: GameState, force: boolean): void {
        this.live.currentState = state;
        this.live.played = this.progress.played;
        if (this.progress.played) this.store.keepSession(gameId, this.keptUnder, state, force);
        else this.store.holdSession(force);
    }

    /** A new game or location: reset per-stage UI, send the full state, log the stage (not one
     * before play: it is no place the player entered). */
    private enterLocation(
        entry: {
            gameId: string;
            stateSchemaVersion: number;
            capabilities: GameCapability[];
            isNewGame: boolean;
            now: number;
        },
        stabilizedState: GameState,
    ): void {
        const { gameId, stateSchemaVersion, capabilities, isNewGame, now } = entry;
        const live = this.live;
        clearOnEntry(live, { isNewGame, now }, msg => this.broadcast(msg));
        this.actorGap.clear();
        live.activeGameId = gameId;
        live.activeSchemaVersion = stateSchemaVersion;
        live.activeCapabilities = capabilities;
        live.unsupportedBuild = null;
        this.takeSample(gameId, stabilizedState, true);

        this.progress.enter(
            stabilizedState,
            isNewGame,
            this.objectiveRules.of(gameId, stabilizedState),
        );

        live.seq++;
        this.broadcast({
            type: 'state:full',
            sessionId: live.sessionId,
            seq: live.seq,
            timestamp: now,
            gameId,
            stateSchemaVersion,
            capabilities,
            state: stabilizedState,
            played: this.progress.played,
        });
        broadcastChangedViews(this.viewsSchedule, this.viewsTarget, {
            gameId,
            state: stabilizedState,
            discrete: true,
        });

        if (!this.progress.played) return;
        this.emitSessionEvent({
            id: crypto.randomBytes(6).toString('hex'),
            timestamp: now,
            gameId,
            kind: 'stage_entered',
            key: stabilizedState.locationId,
        });
    }

    ingestGameStopped(gameId: string): void {
        /* a game whose first reads failed stops without ever streaming */
        this.reading.clear(gameId);
        this.readingNow.end(gameId);
        const keep = (id: string, state: GameState) => this.takeSample(id, state, true);
        stopLiveGame(this.live, gameId, { keep, broadcast: m => this.broadcast(m) });
    }

    private emitSessionEvent(event: SessionEvent): void {
        const live = this.live;
        live.recentEvents = [...live.recentEvents, event].slice(-60);
        live.seq++;
        this.broadcast({ type: 'event', sessionId: live.sessionId, seq: live.seq, event });
    }

    private ingestWrapperState(msg: Extract<WrapperMessage, { type: 'bridge:state' }>): void {
        /* before anything of it is kept: a blocked game's state changes nothing (SETTINGS-74) */
        if (this.gameBlocked(msg.gameId)) return;
        const state = this.bridgeStateEnricher?.(msg.gameId, msg.state) ?? msg.state;
        this.keptUnder = sessionReader(msg.gameId, msg.plugin ?? 'unknown', this.packs);
        this.ingestSample(
            msg.gameId,
            msg.stateSchemaVersion ?? 1,
            msg.capabilities ?? ['location'],
            state,
        );
    }

    /** One launch-wrapper message (already validated by the IPC server). */
    private handleIpcMessage(msg: WrapperMessage): void {
        this.wrapperListener?.();
        if (msg.type === 'bridge:state') {
            this.ingestWrapperState(msg);
        } else if (msg.type === 'bridge:reading') {
            if (!this.gameBlocked(msg.gameId)) this.readingNow.fromWrapper(msg);
        } else if (msg.type === 'bridge:unsupported') {
            this.reportUnsupported(msg.detail);
        } else if (msg.type === 'bridge:problem') {
            this.problems?.log.add(msg.record, msg.said);
        } else if (msg.type === 'bridge:reading-stopped') {
            /* sent after the record's own bridge:problem, so the log holds it */
            this.reading.failed(msg.record, this.problems?.log.idOf(msg.record) ?? null);
        } else {
            this.ingestGameStopped(msg.gameId);
        }
    }

    private broadcast(msg: ServerWsMessage, droppablePositionFrame = false): void {
        broadcastTo(this.clients, msg, droppablePositionFrame);
    }
}
