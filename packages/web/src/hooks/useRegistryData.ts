import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameManifest, HintGraph } from '@mabelguide/sdk';
import type { LocalAssets, RegistrySink } from '../session/registryData.js';
import { emptyLocalAssets, loadRegistryData } from '../session/registryData.js';
import { retryDelayMs } from '../session/retryDelay.js';

/** Where the current game's map data is: none (no game), loading, loaded, or failed to load. */
export type RegistryStatus = 'idle' | 'loading' | 'ready' | 'failed';

/**
 * Asks the PC again while it doesn't answer (MAP-589): `again` changes when it is time to, sooner
 * after the first failed try of a game than after many. `askAgainUnless` returns what calls it off.
 */
function useAskAgain(gameId: string | null) {
    const failures = useRef({ gameId, count: 0 });
    const [again, setAgain] = useState(0);
    const askAgainUnless = useCallback(
        (answered: boolean) => {
            const before = failures.current.gameId === gameId ? failures.current.count : 0;
            const count = answered ? 0 : before + 1;
            failures.current = { gameId, count };
            if (answered) return () => {};
            const timer = setTimeout(() => setAgain(n => n + 1), retryDelayMs(count));
            return () => clearTimeout(timer);
        },
        [gameId],
    );
    return { again, askAgainUnless };
}

function statusOf(
    gameId: string | null,
    loaded: { gameId: string; ok: boolean } | null,
): RegistryStatus {
    if (!gameId) return 'idle';
    if (loaded?.gameId !== gameId) return 'loading';
    return loaded.ok ? 'ready' : 'failed';
}

type GameAssets = { gameId: string; value: LocalAssets };

/* no answer to a re-sync: what was loaded before is still what the PC has */
const assetsAfter = (before: GameAssets | null, now: GameAssets): GameAssets =>
    now.value.extraction === 'unknown' && before?.gameId === now.gameId ? before : now;

/** The current game's registry manifest and hints, plus what was extracted on the player's PC. */
export function useRegistryData(gameId: string | null, registryUrl: string, syncTick: number) {
    const [manifest, setManifest] = useState<GameManifest | null>(null);
    /* hints and local assets carry the game they came from: another game's are never shown, not
     * even for the render between a switch and its effect, yet a re-sync keeps them (no flicker) */
    const [hints, setHints] = useState<{ gameId: string; value: HintGraph } | null>(null);
    const [local, setLocal] = useState<GameAssets | null>(null);
    const [mapsProblem, setMapsProblem] = useState<{ gameId: string; value: string | null } | null>(
        null,
    );
    const [mapsBuild, setMapsBuild] = useState<{
        gameId: string;
        value: string | null;
        olderBy: string | null;
        olderVersion: string | null;
    } | null>(null);
    /* which game's manifest has loaded (a re-sync of the same game keeps it shown, no flicker) */
    const [loaded, setLoaded] = useState<{ gameId: string; ok: boolean } | null>(null);
    const { again, askAgainUnless } = useAskAgain(gameId);
    useEffect(() => {
        if (!gameId) {
            setManifest(null);
            setHints(null);
            setLocal(null);
            setMapsProblem(null);
            setMapsBuild(null);
            /* a relaunch of the same game loads afresh, rather than reading as ready at once */
            setLoaded(null);
            return;
        }
        let cancelled = false;
        let gotManifest = false;
        /* a load that finishes after a switch belongs to the game before: drop what it brings */
        const sink: RegistrySink = {
            isCancelled: () => cancelled,
            setManifest: (m: GameManifest) => {
                if (cancelled) return;
                gotManifest = true;
                setManifest(m);
                setLoaded({ gameId, ok: true });
            },
            setHintGraph: (h: HintGraph) => {
                if (!cancelled) setHints({ gameId, value: h });
            },
            setLocalAssets: (a: LocalAssets) => {
                if (!cancelled) setLocal(prev => assetsAfter(prev, { gameId, value: a }));
            },
            setMapsProblem: (p: string | null) => {
                if (!cancelled) setMapsProblem({ gameId, value: p });
            },
            setMapsBuild: (value, olderBy, olderVersion) => {
                if (!cancelled) setMapsBuild({ gameId, value, olderBy, olderVersion });
            },
        };
        let stopAsking = () => {};
        const settle = (allAnswered: boolean) => {
            /* no manifest (unreachable registry, or one that fails its schema): say so, don't spin */
            if (!cancelled && !gotManifest) {
                setLoaded(prev =>
                    prev?.gameId === gameId && prev.ok ? prev : { gameId, ok: false },
                );
            }
            if (!cancelled) stopAsking = askAgainUnless(allAnswered);
        };
        /* Recovered: a throw is a registry file that didn't come: asked for again */
        loadRegistryData(registryUrl, gameId, sink).then(settle, () => settle(false));
        return () => {
            cancelled = true;
            stopAsking();
        };
    }, [gameId, registryUrl, syncTick, again, askAgainUnless]);
    const status = statusOf(gameId, loaded);
    /* only this game's manifest: on 2026-12-05 the PC showed F-Zero X's title beside Doom 64's
     * state, as Doom 64 had no registry entry and the last game's manifest was never replaced */
    const build = mapsBuild?.gameId === gameId ? mapsBuild : NO_BUILD;
    return {
        manifest: status === 'ready' ? manifest : null,
        hintGraph: hints?.gameId === gameId ? hints.value : null,
        localAssets: local?.gameId === gameId ? local.value : NO_LOCAL_ASSETS,
        mapsProblem: mapsProblem?.gameId === gameId ? mapsProblem.value : null,
        /* MAP-17: which asset code built this game's maps, said on the Map */
        mapsBuild: build.value,
        /* MAP-101: the plugin whose newer code would redraw the pictures too (SHELL-55: its version) */
        mapsOlderBy: build.olderBy,
        mapsOlderVersion: build.olderVersion,
        status,
    };
}

const NO_BUILD = { value: null, olderBy: null, olderVersion: null };

/* while this game's are loading */
const NO_LOCAL_ASSETS = emptyLocalAssets('unknown');
