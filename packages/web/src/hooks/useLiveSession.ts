import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import {
    CustomMapPinSchema,
    playReachedAfter,
    SessionEventSchema,
    type ClientWsMessage,
    type GameState,
    type MapTrail,
    type PackViews,
    type Position3D,
    type ReadingStopped,
    type UnsupportedVersion,
    type SessionEvent,
    type SpotlightTarget,
} from '@gameslate/sdk';
import { z } from 'zod';
import { eventsKeyForGame, loadJson, STORAGE_KEYS } from '../settings/appConfig.js';
import type { ConnStatus, LiveSink } from '../session/liveMessages.js';
import {
    appendEvent,
    mergeRecentEvents,
    patchState,
    pushTrailPoint,
} from '../session/liveMessages.js';
import { openLiveSocket, TRANSPORT_OPEN, type LiveTransport } from '../session/liveSocket.js';
import type { ConsentState } from '../session/consent-messages.js';
import { LiveTransportContext } from '../session/liveTransportContext.js';
import { useStreamStatus } from '../banners/NoGameBanner.js';
import { playerPlaceOf } from '../spoilers/spoiler-scope.js';

/* A counter that changes on every send, so sending the same overlay again still re-shows it. */
export type SpotlightState = { target: SpotlightTarget | null; seq: number } | null;
export type TrailState = { trail: MapTrail | null; seq: number } | null;
/** a pack's views and the game they were computed for */
type GameViews = { gameId: string; views: PackViews };

import type { CompletedPins, CustomPins } from '../map/pinState.js';
import { dropRefusedNote, useNoteRefusal, type NoteRefusalRefs } from './useNoteRefusal.js';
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

/** The run this page is watching (SHELL-28): its game, and whether it has reached play as far
 * as this page has seen. Null when none is open: none seen yet, or the game stopped. */
type RunSeen = { gameId: string; played: boolean } | null;

interface SessionRefs extends NoteRefusalRefs {
    gameIdRef: MutableRefObject<string | null>;
    runRef: MutableRefObject<RunSeen>;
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
    setUnsupportedVersion: (version: UnsupportedVersion | null) => void;
    setReadingStopped: (stopped: ReadingStopped | null) => void;
    setConnectedClients: (count: number) => void;
    setGameId: (gameId: string) => void;
    setGameState: Dispatch<SetStateAction<GameState | null>>;
    setPlayed: (played: boolean) => void;
    setPackViews: (views: GameViews) => void;
    setEvents: Dispatch<SetStateAction<SessionEvent[]>>;
    setSpotlight: Dispatch<SetStateAction<SpotlightState>>;
    setActiveTrail: Dispatch<SetStateAction<TrailState>>;
    setCompletedPins: (pins: CompletedPins) => void;
    setCustomPins: (pins: CustomPins) => void;
    updateCustomPins: (fn: (prev: CustomPins) => CustomPins) => void;
}

/** Whether a state is the player's (SHELL-28), and remembers its game as this device's last
 * played ("Last played", SHELL-25) when it is, so a game seen only before play (its boot, its
 * title) leaves the one before named. A full state says it, as the PC counted the run from its
 * start (always for the PC's kept session); the patches after it carry it on by the phases they
 * change (`playReachedAfter`). */
function seePlayed(
    s: Pick<SessionSetters, 'setPlayed'>,
    refs: Pick<SessionRefs, 'runRef'>,
    seen: { gameId: string; played: boolean },
): void {
    refs.runRef.current = seen;
    s.setPlayed(seen.played);
    if (seen.played) localStorage.setItem(STORAGE_KEYS.lastGameId, seen.gameId);
}

/* whether the live run of `gameId` has reached play with a state in `phase`, for a source that
 * doesn't say (the demo's engine): counted from the first stage this page sees */
function livePlayed(run: RunSeen, gameId: string, phase: GameState['phase']): boolean {
    return playReachedAfter(run?.gameId === gameId && run.played, phase);
}

function sessionSink(s: SessionSetters, refs: SessionRefs): Omit<LiveSink, 'send'> {
    return {
        setConnStatus: status => {
            /* a (re)connecting page joins whatever run is on as a page just opened does: it may
             * have missed the title, or the PC may have restarted, so play counts afresh */
            if (status === 'connecting') refs.runRef.current = null;
            s.setConnStatus(status);
        },
        bumpRegistrySync: () => s.setRegistrySyncTick(t => t + 1),
        bumpGuides: () => s.setGuidesTick(t => t + 1),
        setGameRunning: running => {
            /* a game stopped (or the PC went away) ends its run: the next state starts one */
            if (!running) {
                refs.runRef.current = null;
                /* the partners were other people, playing then: a stopped game's last state
                 * doesn't keep showing them where they stood (COOP-03) */
                s.setGameState(prev => {
                    if (prev?.partners === undefined) return prev;
                    const { partners: _gone, ...kept } = prev;
                    return kept;
                });
            }
            s.setIsGameRunning(running);
        },
        setUnsupportedGame: s.setUnsupportedGame,
        setUnsupportedVersion: s.setUnsupportedVersion,
        setReadingStopped: s.setReadingStopped,
        setConnectedClients: s.setConnectedClients,
        adoptSession: (gameId, state, said) => {
            refs.positionRef.current = state.position;
            refs.trailRef.current = state.position ? [state.position] : [];
            refs.gameIdRef.current = gameId;
            s.setGameId(gameId);
            s.setGameState(state);
            const played = said ?? livePlayed(refs.runRef.current, gameId, state.phase);
            seePlayed(s, refs, { gameId, played });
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
        dropCustomPin: (gameId, pinId, savedAt) =>
            dropRefusedNote(refs, s.updateCustomPins, { gameId, pinId, savedAt }),
        applyPatch: (patch, removed) => {
            /* a run is closed only by a stop or a reconnect, and a full state comes next */
            const run = refs.runRef.current;
            if (run && patch.phase !== undefined) {
                seePlayed(s, refs, {
                    gameId: run.gameId,
                    played: playReachedAfter(run.played, patch.phase),
                });
            }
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
    /* whether the state shown is the player's: its run has reached play (SHELL-28) */
    const [played, setPlayed] = useState(false);
    const runRef = useRef<RunSeen>(null);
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
        played,
        setPlayed,
        runRef,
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

/* A game stopped before its run reached play (SHELL-28: on its boot, its title): it wasn't
 * played, so "Last played" names the game this device kept, as a reload would, and the state
 * shown goes with it. */
function useLastPlayedOnStop(stopped: boolean, session: ReturnType<typeof useGameSession>) {
    /* the game id's ref follows `setGameId` (useGameSession) */
    const { gameState, played, setGameId, setGameState, positionRef, trailRef } = session;
    const beforePlay = gameState !== null && !played;
    useEffect(() => {
        if (!stopped || !beforePlay) return;
        positionRef.current = null;
        trailRef.current = [];
        setGameId(localStorage.getItem(STORAGE_KEYS.lastGameId));
        setGameState(null);
    }, [stopped, beforePlay, setGameId, setGameState, positionRef, trailRef]);
}

/** The link's own status: connected or not, how many screens, whether a game runs. */
function useLinkStatus() {
    const [connStatus, setConnStatus] = useState<ConnStatus>('connecting');
    const [connectedClients, setConnectedClients] = useState(1);
    const [isGameRunning, setIsGameRunning] = useState(false);
    const [unsupportedGame, setUnsupportedGame] = useState<string | null>(null);
    const [unsupportedVersion, setUnsupportedVersion] = useState<UnsupportedVersion | null>(null);
    const [readingStopped, setReadingStopped] = useState<ReadingStopped | null>(null);
    const [registrySyncTick, setRegistrySyncTick] = useState(0);
    const [guidesTick, setGuidesTick] = useState(0);
    const [pageIsStale, setPageIsStale] = useState(false);
    const [consent, setConsent] = useState<ConsentState | null>(null);
    /* one object for the life of the screen: the socket effect depends on it */
    const setters = useMemo(
        () => ({
            setConnStatus,
            setConnectedClients,
            setIsGameRunning,
            setUnsupportedGame,
            setUnsupportedVersion,
            setReadingStopped,
            setRegistrySyncTick,
            setGuidesTick,
            setPageIsStale,
            setConsent,
        }),
        [],
    );
    return {
        status: {
            /* a page that can't read the PC isn't showing a live link, whatever the socket says */
            connStatus: pageIsStale ? ('offline' as const) : connStatus,
            connectedClients,
            isGameRunning,
            /* SHELL-32, 33: what the PC said last, which a dropped link leaves untold: neither the
             * plain words nor the developer's line they stand in for are shown then */
            unsupportedGame: connStatus === 'live' && !pageIsStale ? unsupportedGame : null,
            unsupportedVersion: connStatus === 'live' && !pageIsStale ? unsupportedVersion : null,
            /* REPORTS-25: what the PC said last, which a dropped link leaves untold: none then */
            readingStopped: connStatus === 'live' && !pageIsStale ? readingStopped : null,
            registrySyncTick,
            guidesTick,
            pageIsStale,
            /* the PC's first-time read prompt as it stands; a dropped link leaves it untold, as
             * with the stopped line (SETTINGS-107, 115) */
            consent: connStatus === 'live' && !pageIsStale ? consent : null,
        },
        setters,
    };
}

/**
 * The live link to the daemon: game state and events, who else is connected, and the shared map
 * overlays (spotlight, trail, done/custom pins).
 */
export function useLiveSession(onNoteNotKept: () => void = () => undefined) {
    const link = useLinkStatus();
    const wsRef = useRef<LiveTransport | null>(null);
    const transport = useContext(LiveTransportContext);
    const session = useGameSession();
    const shared = useSharedMapState();
    const { setGameId, setGameState, setPlayed, setPackViews, setEvents, runRef } = session;
    const { gameIdRef, positionRef, trailRef } = session;
    const { setSpotlight, setActiveTrail, setCompletedPins, setCustomPins } = shared;
    const { updateCustomPins } = shared;
    const noteRefs = useNoteRefusal(shared.customPinsByGame, onNoteNotKept);

    useCleanMapPerLocation(session, shared);
    /* the stop counts as the screen counts it (SHELL-26): a restart's blip doesn't swap the game */
    const stream = useStreamStatus(link.status.connStatus, link.status.isGameRunning);
    useLastPlayedOnStop(stream === 'not-streaming', session);

    useEffect(() => {
        const sink = sessionSink(
            {
                ...link.setters,
                setGameId,
                setGameState,
                setPlayed,
                setPackViews,
                setEvents,
                setSpotlight,
                setActiveTrail,
                setCompletedPins,
                setCustomPins,
                updateCustomPins,
            },
            { gameIdRef, runRef, positionRef, trailRef, ...noteRefs },
        );
        return openLiveSocket({
            sink,
            transport,
            onSocket: ws => (wsRef.current = ws),
            onDisconnected: () => link.setters.setConnStatus('offline'),
            onIncompatible: () => link.setters.setPageIsStale(true),
            onConsent: link.setters.setConsent,
        });
        /* every dependency is a stable setter or ref (the transport is chosen once): the socket opens once */
    }, [
        transport,
        link.setters,
        setGameId,
        setGameState,
        setPlayed,
        setPackViews,
        setEvents,
        setSpotlight,
        setActiveTrail,
        setCompletedPins,
        setCustomPins,
        updateCustomPins,
        gameIdRef,
        runRef,
        positionRef,
        trailRef,
        noteRefs,
    ]);

    const actions = overlayActions(wsRef, setSpotlight, setActiveTrail);
    return {
        ...link.status,
        /** the held stream status the whole screen goes by (SHELL-26), computed once */
        stream,
        gameId: session.gameId,
        gameState: session.gameState,
        /* the player's place: none before the run reaches play (SHELL-28, SPOILERS-30) */
        playerPlace: playerPlaceOf(session.gameState, session.played),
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
