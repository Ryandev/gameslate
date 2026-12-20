import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import {
    CustomMapPinSchema,
    SessionEventSchema,
    type ClientWsMessage,
    type GameState,
    type MapTrail,
    type PackViews,
    type Position3D,
    type SessionEvent,
    type SpotlightTarget,
} from '@gameslate/sdk';
import { z } from 'zod';
import { eventsKeyForGame, loadJson, STORAGE_KEYS } from '../appConfig.js';
import type { ConnStatus, LiveSink } from '../session/liveMessages.js';
import {
    appendEvent,
    mergeRecentEvents,
    patchState,
    pushTrailPoint,
} from '../session/liveMessages.js';
import { openLiveSocket, TRANSPORT_OPEN, type LiveTransport } from '../session/liveSocket.js';
import { LiveTransportContext } from '../session/liveTransportContext.js';

/* A counter that changes on every send, so sending the same overlay again still re-shows it. */
export type SpotlightState = { target: SpotlightTarget | null; seq: number } | null;
export type TrailState = { trail: MapTrail | null; seq: number } | null;
/** a pack's views and the game they were computed for */
type GameViews = { gameId: string; views: PackViews };

import type { CompletedPins, CustomPins } from '../map/pinState.js';
export type { CompletedPins, CustomPins };
const CompletedPinsSchema = z.record(z.string(), z.array(z.string()));
const CustomPinsSchema = z.record(z.string(), z.array(CustomMapPinSchema));
const SessionEventsSchema = z.array(SessionEventSchema);

const bumpSpotlight =
    (target: SpotlightTarget | null) =>
    (prev: SpotlightState): SpotlightState => ({ target, seq: (prev?.seq ?? 0) + 1 });
const bumpTrail =
    (trail: MapTrail | null) =>
    (prev: TrailState): TrailState => ({ trail, seq: (prev?.seq ?? 0) + 1 });

/** React state persisted to localStorage on every update; `update` derives from the previous value. */
function usePersisted<T>(key: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, fallback: T) {
    const [value, setValue] = useState<T>(() => loadJson(key, schema, fallback));
    const update = useCallback(
        (fn: (prev: T) => T) =>
            setValue(prev => {
                const next = fn(prev);
                localStorage.setItem(key, JSON.stringify(next));
                return next;
            }),
        [key],
    );
    const set = useCallback((next: T) => update(() => next), [update]);
    return [value, set, update] as const;
}

interface SessionRefs {
    gameIdRef: MutableRefObject<string | null>;
    positionRef: MutableRefObject<Position3D | null>;
    trailRef: MutableRefObject<Position3D[]>;
}

/** Stable React setters the socket writes through (identities never change between renders). */
interface SessionSetters {
    setConnStatus: Dispatch<SetStateAction<ConnStatus>>;
    setRegistrySyncTick: Dispatch<SetStateAction<number>>;
    setGuidesTick: Dispatch<SetStateAction<number>>;
    setIsGameRunning: (running: boolean) => void;
    setUnsupportedGame: (detail: string | null) => void;
    setConnectedClients: (count: number) => void;
    setGameId: (gameId: string) => void;
    setGameState: Dispatch<SetStateAction<GameState | null>>;
    setPackViews: (views: GameViews) => void;
    setEvents: Dispatch<SetStateAction<SessionEvent[]>>;
    setSpotlight: Dispatch<SetStateAction<SpotlightState>>;
    setActiveTrail: Dispatch<SetStateAction<TrailState>>;
    setCompletedPins: (pins: CompletedPins) => void;
    setCustomPins: (pins: CustomPins) => void;
}

/** Remembers the game shown as this device's last played ("Last played", SHELL-25); a game only
 * on its title (`GamePhaseSchema`) wasn't played, so the one before stays (SHELL-28). Leaving the
 * title for play always comes as a full state, so a patch never has a game to remember. */
function rememberLastPlayed(gameId: string, state: GameState): void {
    if (state.phase === 'title') return;
    localStorage.setItem(STORAGE_KEYS.lastGameId, gameId);
}

function sessionSink(s: SessionSetters, refs: SessionRefs): Omit<LiveSink, 'send'> {
    return {
        setConnStatus: s.setConnStatus,
        bumpRegistrySync: () => s.setRegistrySyncTick(t => t + 1),
        bumpGuides: () => s.setGuidesTick(t => t + 1),
        setGameRunning: s.setIsGameRunning,
        setUnsupportedGame: s.setUnsupportedGame,
        setConnectedClients: s.setConnectedClients,
        adoptSession: (gameId, state) => {
            refs.positionRef.current = state.position;
            refs.trailRef.current = state.position ? [state.position] : [];
            refs.gameIdRef.current = gameId;
            s.setGameId(gameId);
            s.setGameState(state);
            rememberLastPlayed(gameId, state);
        },
        setPackViews: (gameId, views) => s.setPackViews({ gameId, views }),
        mergeEvents: (gameId, incoming) =>
            s.setEvents(prev => {
                const merged = mergeRecentEvents(prev, incoming, gameId);
                localStorage.setItem(eventsKeyForGame(gameId), JSON.stringify(merged));
                return merged;
            }),
        appendEvent: event =>
            s.setEvents(prev => {
                const { events, added } = appendEvent(prev, event);
                if (added)
                    localStorage.setItem(eventsKeyForGame(event.gameId), JSON.stringify(events));
                return events;
            }),
        showSpotlight: target => s.setSpotlight(bumpSpotlight(target)),
        showTrail: trail => s.setActiveTrail(bumpTrail(trail)),
        setCompletedPins: s.setCompletedPins,
        setCustomPins: s.setCustomPins,
        applyPatch: (patch, removed) => {
            if ('position' in patch) {
                refs.positionRef.current = patch.position ?? null;
                pushTrailPoint(refs.trailRef.current, patch.position);
            }
            s.setGameState(prev => {
                if (!prev) return prev;
                return patchState(prev, patch, removed).shown;
            });
        },
        currentGameId: () => refs.gameIdRef.current,
    };
}

/** The current game, its state, its pack's views and its event history (each game keeps its own). */
function useGameSession() {
    const [packViews, setPackViews] = useState<GameViews | null>(null);
    const [gameId, setGameId] = useState<string | null>(() =>
        localStorage.getItem(STORAGE_KEYS.lastGameId),
    );
    /* no game's state is kept across visits: with none live the app shows no game (SHELL-23); only
     * its id is, for "Last played" (SHELL-25) */
    const [gameState, setGameState] = useState<GameState | null>(null);
    useEffect(() => {
        localStorage.removeItem(STORAGE_KEYS.lastState);
    }, []);
    const [events, setEvents] = useState<SessionEvent[]>(() =>
        gameId ? loadJson(eventsKeyForGame(gameId), SessionEventsSchema, []) : [],
    );
    const gameIdRef = useRef<string | null>(gameId);
    const positionRef = useRef<Position3D | null>(null);
    const trailRef = useRef<Position3D[]>([]);
    useEffect(() => {
        gameIdRef.current = gameId;
        setEvents(gameId ? loadJson(eventsKeyForGame(gameId), SessionEventsSchema, []) : []);
    }, [gameId]);
    return {
        gameId,
        setGameId,
        gameState,
        setGameState,
        /* views of another game's state (a game just switched) aren't this one's */
        packViews: packViews?.gameId === gameId ? packViews.views : null,
        setPackViews,
        events,
        setEvents,
        gameIdRef,
        positionRef,
        trailRef,
    };
}

/** Shared map overlays and pin marks, which every screen shows. */
function useSharedMapState() {
    const [spotlight, setSpotlight] = useState<SpotlightState>(null);
    const [activeTrail, setActiveTrail] = useState<TrailState>(null);
    const [completedPinsByGame, setCompletedPins, updateCompletedPins] = usePersisted(
        STORAGE_KEYS.completedPins,
        CompletedPinsSchema,
        {},
    );
    const [customPinsByGame, setCustomPins, updateCustomPins] = usePersisted(
        STORAGE_KEYS.customPins,
        CustomPinsSchema,
        {},
    );
    return {
        spotlight,
        setSpotlight,
        activeTrail,
        setActiveTrail,
        completedPinsByGame,
        setCompletedPins,
        updateCompletedPins,
        customPinsByGame,
        setCustomPins,
        updateCustomPins,
    };
}

/** Sending to the daemon, and the overlay changes this screen makes and shares. */
function overlayActions(
    wsRef: MutableRefObject<LiveTransport | null>,
    setSpotlight: Dispatch<SetStateAction<SpotlightState>>,
    setActiveTrail: Dispatch<SetStateAction<TrailState>>,
) {
    /** Sends when connected; otherwise the change stays on this screen only. */
    const send = (payload: ClientWsMessage) => {
        const ws = wsRef.current;
        if (ws && ws.readyState === TRANSPORT_OPEN) ws.send(JSON.stringify(payload));
    };
    const showSpotlight = (target: SpotlightTarget | null) => setSpotlight(bumpSpotlight(target));
    /** Shows a trail on every screen; clearing it clears the spotlight too. */
    const broadcastTrail = (trail: MapTrail | null) => {
        send({ type: 'trail', trail });
        setActiveTrail(bumpTrail(trail));
        if (!trail) {
            send({ type: 'spotlight', clear: true });
            showSpotlight(null);
        }
    };
    return { send, showSpotlight, broadcastTrail };
}

/* A new location starts with a clean map: no stale spotlight, trail or walked path */
function useCleanMapPerLocation(
    session: ReturnType<typeof useGameSession>,
    shared: ReturnType<typeof useSharedMapState>,
) {
    const { setSpotlight, setActiveTrail } = shared;
    const { trailRef, positionRef } = session;
    const locationId = session.gameState?.locationId;
    useEffect(() => {
        setSpotlight(null);
        setActiveTrail(null);
        trailRef.current = positionRef.current ? [positionRef.current] : [];
    }, [locationId, setSpotlight, setActiveTrail, trailRef, positionRef]);
}

/* A game stopped while on its title (SHELL-28): it wasn't played, so "Last played" names the
 * game this device kept, as a reload would, and the title's state goes with it. */
function useLastPlayedOnStop(isGameRunning: boolean, session: ReturnType<typeof useGameSession>) {
    /* the game id's ref follows `setGameId` (useGameSession) */
    const { gameState, setGameId, setGameState, positionRef, trailRef } = session;
    const onTitle = gameState?.phase === 'title';
    useEffect(() => {
        if (isGameRunning || !onTitle) return;
        positionRef.current = null;
        trailRef.current = [];
        setGameId(localStorage.getItem(STORAGE_KEYS.lastGameId));
        setGameState(null);
    }, [isGameRunning, onTitle, setGameId, setGameState, positionRef, trailRef]);
}

/** The link's own status: connected or not, how many screens, whether a game runs. */
function useLinkStatus() {
    const [connStatus, setConnStatus] = useState<ConnStatus>('connecting');
    const [connectedClients, setConnectedClients] = useState(1);
    const [isGameRunning, setIsGameRunning] = useState(false);
    const [unsupportedGame, setUnsupportedGame] = useState<string | null>(null);
    const [registrySyncTick, setRegistrySyncTick] = useState(0);
    const [guidesTick, setGuidesTick] = useState(0);
    const [pageIsStale, setPageIsStale] = useState(false);
    /* one object for the life of the screen: the socket effect depends on it */
    const setters = useMemo(
        () => ({
            setConnStatus,
            setConnectedClients,
            setIsGameRunning,
            setUnsupportedGame,
            setRegistrySyncTick,
            setGuidesTick,
            setPageIsStale,
        }),
        [],
    );
    return {
        status: {
            /* a page that can't read the PC isn't showing a live link, whatever the socket says */
            connStatus: pageIsStale ? ('offline' as const) : connStatus,
            connectedClients,
            isGameRunning,
            unsupportedGame,
            registrySyncTick,
            guidesTick,
            pageIsStale,
        },
        setters,
    };
}

/**
 * The live link to the daemon: game state and events, who else is connected, and the shared map
 * overlays (spotlight, trail, done/custom pins).
 */
export function useLiveSession() {
    const link = useLinkStatus();
    const wsRef = useRef<LiveTransport | null>(null);
    const transport = useContext(LiveTransportContext);
    const session = useGameSession();
    const shared = useSharedMapState();
    const { setGameId, setGameState, setPackViews, setEvents, gameIdRef, positionRef, trailRef } =
        session;
    const { setSpotlight, setActiveTrail, setCompletedPins, setCustomPins } = shared;

    useCleanMapPerLocation(session, shared);
    useLastPlayedOnStop(link.status.isGameRunning, session);

    useEffect(() => {
        const sink = sessionSink(
            {
                ...link.setters,
                setGameId,
                setGameState,
                setPackViews,
                setEvents,
                setSpotlight,
                setActiveTrail,
                setCompletedPins,
                setCustomPins,
            },
            { gameIdRef, positionRef, trailRef },
        );
        return openLiveSocket({
            sink,
            transport,
            onSocket: ws => (wsRef.current = ws),
            onDisconnected: () => link.setters.setConnStatus('offline'),
            onIncompatible: () => link.setters.setPageIsStale(true),
        });
        /* every dependency is a stable setter or ref (the transport is chosen once): the socket opens once */
    }, [
        transport,
        link.setters,
        setGameId,
        setGameState,
        setPackViews,
        setEvents,
        setSpotlight,
        setActiveTrail,
        setCompletedPins,
        setCustomPins,
        gameIdRef,
        positionRef,
        trailRef,
    ]);

    const actions = overlayActions(wsRef, setSpotlight, setActiveTrail);
    return {
        ...link.status,
        gameId: session.gameId,
        gameState: session.gameState,
        packViews: session.packViews,
        events: session.events,
        gameIdRef,
        positionRef,
        trailRef,
        spotlight: shared.spotlight,
        activeTrail: shared.activeTrail,
        ...actions,
        completedPinsByGame: shared.completedPinsByGame,
        updateCompletedPins: shared.updateCompletedPins,
        customPinsByGame: shared.customPinsByGame,
        updateCustomPins: shared.updateCustomPins,
    };
}

export type LiveSession = ReturnType<typeof useLiveSession>;
