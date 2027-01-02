import os from 'node:os';
import type { WebSocket } from 'ws';
import {
    diffGameState,
    type DiscStatus,
    type GameCapability,
    type GameManifest,
    type GameState,
    type NetworkAccessResponse,
    type PairingView,
    type ServerWsMessage,
} from '@mabelguide/sdk';
import { accessPolicy, type AccessPolicy } from './network/access.js';
import { GameObjectiveRules, loadGameObjectives } from './pack/game-objectives.js';
import { serveOn, type HttpContext } from './http/http-routes.js';
import { newScreenServer, SocketCounts } from './http/ws-limits.js';
import { MapsWatch } from './assets/maps-watch.js';
import { LaunchWrapperIpc, type OpenedProgram, type WrapperMessage } from './ipc-server.js';
import type { KnownWrapper } from './attach/launch-descent.js';
import {
    clearOnEntry,
    emitSessionEvent,
    emitStageEntered,
    locationIn,
    newLiveSession,
    stopLiveGame,
} from './live-session.js';
import { clearUnsupported, setUnsupported, unsupportedFrame } from './live-unsupported.js';
import type { FoundVersion } from './unsupported-version.js';
import { daemonNetwork, type NetworkAccess } from './network/network-access.js';
import { daemonPairing, MIGRATED_NOTICE, type Pairing } from './pairing/pairing.js';
import { daemonConnect, type ConnectPhone } from './pairing/connect-phone.js';
import type { BuildQuestion } from './plugins/build-question.js';
import { NO_MISSION_LABELS } from './pack/mission-labels.js';
import { PackCatalog } from './pack/pack-views.js';
import type { PluginControl } from './plugins/control.js';
import type { PluginOpener } from './plugins/plugin-opener.js';
import { ReadingNow } from './attach/reading-now.js';
import { ReadingBlocks } from './attach/reading-blocks.js';
import type { ConsentDesk } from './attach/consent-desk.js';
import { buildOnLaunch } from './plugins/launch-build.js';
import { answeringAt, daemonConsent } from './attach/consent-wiring.js';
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
import { closeAllClients, sendToAll, startHeartbeat, type WsHost } from './http/ws-session.js';
import { wallClockMs } from '@mabelguide/sources';
import type { ProblemLog } from './problems/problem-log.js';
import { ReadingStoppedState } from './reading-stopped.js';
import { GuideRoutes } from './guides/guide-routes.js';
import type { DaemonOptions } from './daemon-options.js';
import type { ProblemRoutes } from './problems/problem-routes.js';
import { UpdateRoutes } from './updates/update-routes.js';
import { daemonUninstall, type UninstallRoutes } from './cli/uninstall.js';

export type { DaemonOptions } from './daemon-options.js';

export class MabelDaemon {
    private readonly opts: DaemonOptions;
    private readonly policy: AccessPolicy;
    private readonly store: PlayerStore;
    private readonly guides: GuideRoutes;
    private readonly live = newLiveSession();
    /** the game whose plugin failed a read (REPORTS-25), told to every screen */
    readonly reading = new ReadingStoppedState(
        () => ({
            manifests: (this.pluginControl?.manifests() ?? []).map(({ manifest }) => manifest),
            sources: this.pluginControl?.loadedPlugins().sources ?? [],
        }),
        stopped => this.broadcast({ type: 'game:reading', stopped }),
    );

    private readonly progress = new PlayerProgress();
    /* Actor lists absent for one sample, shown from the sample before (actor-gap.ts) */
    private readonly actorGap = new Set<ActorField>();

    private readonly wss = newScreenServer();
    private readonly network: NetworkAccess;
    /** the devices that may change what the PC runs or reads (docs/specs/pairing.md) */
    readonly pairing: Pairing;
    /** the PC's ask for the Connect a phone or tablet card: the tray's choice, `mabel connect` (FIRSTRUN-04) */
    readonly connect: ConnectPhone;
    /** whom the player said not now to "Build the maps for <game>?" (FIRSTRUN-12): the plugin
     * control's own, so the route that writes an answer and what reads it are one */
    private buildQuestion: BuildQuestion | undefined;
    private readonly ipc: LaunchWrapperIpc;
    private bridgeStateEnricher: ((gameId: string, state: GameState) => GameState) | null = null;
    private wrapperListener: (() => void) | null = null;
    private readonly unreadListeners = new Set<(gameId: string) => void>();
    private readonly answersListeners = new Set<() => void>();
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
    private pluginOpener: PluginOpener | null = null;
    /* each wrapped game whose plugin was asked for, with the call that lets that plugin go */
    private readonly openedForGames = new Map<string, (() => void) | null>();
    /** what the readers are reading now (SETTINGS-71) */
    readonly readingNow = new ReadingNow(wallClockMs, gameId => this.reading.clear(gameId));
    private problems: { routes: ProblemRoutes; log: ProblemLog } | null = null;
    private discStatus: () => DiscStatus | null = () => null;
    /** Settings → Updates' routes (docs/specs/updates.md); the tester's build gives its updater. */
    updates = new UpdateRoutes(null);
    /** Settings → Uninstall Mabel (docs/specs/uninstall.md, its exit code hold UNINSTALL-06) */
    readonly uninstall: UninstallRoutes;
    private readonly viewsSchedule: ViewsSchedule = unsentViewsSchedule();
    private heartbeatTimer: NodeJS.Timeout | null = null;
    private clients = new Set<WebSocket>();
    /* the maps a command in a terminal builds while a page is open (MAP-663) */
    private readonly mapsWatch: MapsWatch | null;

    /* Both route through `this.broadcast` at call time, so a test's spy on it sees every frame. */
    private readonly wsHost: WsHost;
    private readonly viewsTarget: ViewsTarget;

    /** A running game that can't be read (or null when none): shown to the player, not hidden. */
    reportUnsupported(detail: string | null, onlyIf?: string, found?: FoundVersion): void {
        if (setUnsupported(this.live, detail, onlyIf, found))
            this.broadcast(unsupportedFrame(this.live));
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
    /** the first-time read prompt: nothing a wrapper sends is taken until it says so (SETTINGS-107) */
    readonly consent: ConsentDesk;
    /* the plugin control's question once it is wired in: main switch, live switch, held switch and
     * every damaged file (SETTINGS-296); before it, the block file alone */
    private gameBlocked = (gameId: string) =>
        this.pluginControl?.liveRefused(gameId) ?? this.blocks.gameRefused(gameId);

    setPluginControl(control: PluginControl): void {
        this.pluginControl = answeringAt(this.consent, control);
        this.buildQuestion = control.opts.buildQuestion;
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
        this.mapsWatch?.told(gameId);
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

    /** Told when the consent desk takes a game's answer away, in that step (WINGAME-08): a reader
     * that holds a handle on the program closes it then, not at its next sample. Every reader the
     * daemon runs is told, each about its own game. */
    onUnread(fn: (gameId: string) => void): void {
        this.unreadListeners.add(fn);
    }

    /** Told when an answer, a block or the plugins changed, in that step: a reader still searching
     * an emulator for a game, which no question is open about, closes it then (SETTINGS-120). */
    onAnswersChanged(fn: () => void): void {
        this.answersListeners.add(fn);
    }

    setBridgeStateEnricher(fn: ((gameId: string, state: GameState) => GameState) | null): void {
        this.bridgeStateEnricher = fn;
    }

    /** The one door to a plugin's code (PLUGINLOAD-04). The daemon asks it for a wrapped game
     * only, when it accepts that game's first state; a page never does (PLUGINLOAD-05, 22). */
    setPluginOpener(opener: PluginOpener | null): void {
        this.pluginOpener = opener;
    }

    /* a wrapped game's plugin is opened once, for its first accepted state, until the game stops */
    private openForFirstState(gameId: string): void {
        if (this.openedForGames.has(gameId)) return;
        this.openedForGames.set(gameId, null);
        const owner = this.pluginControl
            ?.manifests()
            .find(p => p.manifest.games.some(g => g.id === gameId));
        if (!owner || !this.pluginOpener) return;
        const pluginId = owner.manifest.id;
        /* held while the game streams, so its plugin isn't closed under it (PLUGINLOAD-11), and before it is
         * open: one that fails now is opened again for a later state's views */
        const release = this.pluginOpener.holdForGame(pluginId, gameId);
        this.openedForGames.set(gameId, release);
        /* a failed open is logged in the handler; no state waits on it */
        void this.pluginOpener.open(pluginId, gameId).then(opened => {
            if (!opened.success) {
                console.error(
                    `[plugins] ${pluginId} could not be opened for ${gameId}: ${opened.kind}`,
                );
                return;
            }
            /* the game stopped since, or started again and asked anew */
            if (this.openedForGames.get(gameId) !== release) return;
            /* the state that asked had no views yet, and a game standing still sends no other */
            const state = this.viewsTarget.stateOf(gameId);
            if (state)
                broadcastChangedViews(this.viewsSchedule, this.viewsTarget, {
                    gameId,
                    state,
                    discrete: true,
                });
        });
    }

    constructor(opts: DaemonOptions) {
        this.opts = opts;
        this.mapsWatch = opts.localAssetsDir
            ? new MapsWatch(
                  opts.localAssetsDir,
                  this.activeGame,
                  gameId => this.pluginControl?.isBuilding(gameId) ?? false,
                  gameId => this.announceAssetsUpdated(gameId),
              )
            : null;
        this.blocks = new ReadingBlocks(opts.configDir, line => console.error(line));
        this.consent = daemonConsent(opts.configDir, {
            control: () => this.pluginControl,
            say: (notice, onlyIf) => this.reportUnsupported(notice, onlyIf),
            reading: this.readingNow,
            unread: gameId => {
                this.endLiveSession(gameId);
                for (const told of this.unreadListeners) told(gameId);
            },
            changed: () => this.answersListeners.forEach(told => told()),
            wrappers: () => this.ipc.wrappers(),
        });
        this.policy = accessPolicy(os.hostname(), opts.extraHosts, () => this.network.httpsName);
        this.store = new PlayerStore(opts.configDir);
        this.guides = new GuideRoutes(this.store, opts.guideFetch, undefined, () =>
            this.broadcast({ type: 'guides:changed' }),
        );
        this.uninstall = daemonUninstall(opts);
        this.ipc = new LaunchWrapperIpc(opts.ipcSocketPath, {
            onMessage: (msg, opened) => this.handleIpcMessage(msg, opened),
            onGameGone: gameId => this.ingestGameStopped(gameId),
            onNoWrappers: () => this.consent.wrappersGone(),
        });
        this.wsHost = {
            live: this.live,
            readingStopped: () => this.reading.now(),
            clients: this.clients,
            policy: this.policy,
            store: this.store,
            packs: () => this.packs,
            broadcast: msg => this.broadcast(msg),
            consent: this.consent,
            networkOn: () => this.network.isOn,
            sockets: new SocketCounts(),
        };
        this.viewsTarget = {
            packs: () => this.packs,
            stateOf: gameId => (this.live.activeGameId === gameId ? this.live.currentState : null),
            broadcast: msg => this.broadcast(msg),
        };
        this.pairing = daemonPairing(opts.configDir, () => this.network);
        this.connect = daemonConnect(this.pairing, () => this.network);
        const serving = { network: () => this.network, wss: this.wss, ws: this.wsHost };
        this.network = daemonNetwork(opts, {
            serve: server => serveOn(server, { ...serving, context: () => this.httpContext() }),
            mdnsFqdn: this.policy.mdnsFqdn,
            hasMain: () => {
                const view = this.pairing.viewFor({ kind: 'pc' });
                return view.asker === 'pc' && view.main !== 'none';
            },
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
        this.mapsWatch?.start();
    }

    async stop(): Promise<void> {
        this.mapsWatch?.stop();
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
            connect: this.connect,
            buildQuestion: this.buildQuestion,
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
            event => emitSessionEvent(this.live, event, m => this.broadcast(m)),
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
        // buildOnLaunch never rejects (a failure is logged inside it), so the drop is safe (MAP-80)
        if (isNewGame && this.pluginControl) void buildOnLaunch(this.pluginControl, gameId);
        /* a place entered while a build runs: its parts go first (MAP-330) */
        if (!isNewGame)
            this.pluginControl?.placeEntered(gameId, stabilizedState.locationId ?? null);
        live.activeSchemaVersion = stateSchemaVersion;
        live.activeCapabilities = capabilities;
        clearUnsupported(live);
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

        if (this.progress.played)
            emitStageEntered(this.live, { gameId, state: stabilizedState, now }, m =>
                this.broadcast(m),
            );
    }

    ingestGameStopped(gameId: string): void {
        /* a game whose first reads failed stops without ever streaming */
        this.openedForGames.get(gameId)?.();
        this.openedForGames.delete(gameId);
        this.readingNow.end(gameId);
        this.consent.gameStopped(gameId);
        this.pluginControl?.gameStopped(gameId);
        this.endLiveSession(gameId);
    }

    /* a quit's end of the live session, the consent question left alone (SETTINGS-121) */
    private endLiveSession(gameId: string): void {
        const keep = (id: string, state: GameState) => this.takeSample(id, state, true);
        stopLiveGame(this.live, gameId, { keep, broadcast: m => this.broadcast(m) });
    }

    /* whether what a wrapper says of a game is taken: a blocked game's, or one no answer lets a plugin
     * read, changes nothing (SETTINGS-74, 107, 113, 666) */
    private mayTake(gameId: string, opened: OpenedProgram | null): boolean {
        return !this.gameBlocked(gameId) && this.consent.mayRead(gameId, opened);
    }

    /* sent after the record's own bridge:problem, so the log holds it. A game that may not be read has no
     * line: nobody tries it again, and no state of it would take the line down (REPORTS-25) */
    private wrapperStopped(
        { record, retryInMs }: Extract<WrapperMessage, { type: 'bridge:reading-stopped' }>,
        opened: OpenedProgram | null,
    ): void {
        /* a wrapper from before this order says it before the game it reads: asking then would put a question
         * about a program nobody named */
        if (opened === null) return;
        const gameId = record.source === 'plugin' ? record.problem.gameId : undefined;
        if (gameId !== undefined && !this.mayTake(gameId, opened)) return;
        this.reading.failedInWrapper(record, this.problems?.log.idOf(record) ?? null, retryInMs);
    }

    private ingestWrapperState(
        msg: Extract<WrapperMessage, { type: 'bridge:state' }>,
        opened: OpenedProgram | null,
    ): void {
        /* before anything of it is kept */
        if (!this.mayTake(msg.gameId, opened)) return;
        this.openForFirstState(msg.gameId);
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
    private handleIpcMessage(msg: WrapperMessage, opened: OpenedProgram | null): void {
        this.wrapperListener?.();
        if (msg.type === 'bridge:state') {
            this.ingestWrapperState(msg, opened);
        } else if (msg.type === 'bridge:reading') {
            if (!this.gameBlocked(msg.gameId)) this.consent.fromWrapper(msg);
        } else if (msg.type === 'bridge:unsupported') {
            this.reportUnsupported(msg.detail, undefined, msg.version);
        } else if (msg.type === 'bridge:unsupported-gone') {
            this.reportUnsupported(null, msg.detail);
        } else if (msg.type === 'bridge:problem') {
            this.problems?.log.add(msg.record, msg.said);
        } else if (msg.type === 'bridge:reading-stopped') {
            this.wrapperStopped(msg, opened);
        } else {
            this.ingestGameStopped(msg.gameId);
        }
    }

    private broadcast(msg: ServerWsMessage, droppablePositionFrame = false): void {
        sendToAll(this.wsHost, msg, droppablePositionFrame);
    }
}
