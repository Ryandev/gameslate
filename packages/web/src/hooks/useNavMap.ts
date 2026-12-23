import { useEffect, useState } from 'react';
import { NavGraphSchema, type MapLayer, type NavGraph } from '@gameslate/sdk';
import { NavMap } from '../nav/navMap.js';
import { NavFetchFailed, navProblemOf, type NavProblem } from '../nav/navProblem.js';

/** A place's walk graphs, and what the player should hear when they can't be used. */
export interface NavLoad {
    /** routing over every floor's graph, joined by their stairs and doors; null routes straight */
    nav: NavMap | null;
    problem: NavProblem | null;
    /** loads them again (offered when the PC didn't answer) */
    retry: () => void;
}

const HTTP_NOT_FOUND = 404;

async function fetchGraph(url: string, layer: string): Promise<NavGraph> {
    const r = await fetch(url).catch((e: unknown) => {
        throw new NavFetchFailed(layer, 'unreachable', String(e));
    });
    if (r.status === HTTP_NOT_FOUND) throw new NavFetchFailed(layer, 'missing', 'not found');
    if (!r.ok) throw new NavFetchFailed(layer, 'unreachable', `HTTP ${r.status}`);
    const parsed = NavGraphSchema.safeParse(await r.json().catch(() => undefined));
    if (!parsed.success) throw new NavFetchFailed(layer, 'unreadable', parsed.error.message);
    return parsed.data;
}

/* Every floor's graph or none: a floor left out would cut the stairs that lead to it. */
async function loadNavMap(
    { gameId, unitsPerMeter }: { gameId: string; unitsPerMeter: number },
    layerIds: readonly string[],
    q: string,
): Promise<NavMap> {
    const graphs = await Promise.all(
        layerIds.map(id => fetchGraph(`/local-assets/${gameId}/navs/${id}.json${q}`, id)),
    );
    return new NavMap(Object.fromEntries(layerIds.map((id, i) => [id, graphs[i]])), {
        unitsPerMeter,
    });
}

/**
 * The walk graphs for a place's floors, when the extractor wrote them (local-assets
 * navs/<layerId>.json): routes then follow walkable ground, up and down floors, instead of
 * straight lines.
 */
export function useNavMap(
    gameId: string | null | undefined,
    /** the pack's scale; none until its pack has loaded, and no routes until then */
    unitsPerMeter: number | undefined,
    /** the place's floors that have a walk graph (memoised: a new array reloads them) */
    floors: readonly MapLayer[],
    assetRev: string,
): NavLoad {
    const [loaded, setLoaded] = useState<{
        key: string;
        nav: NavMap | null;
        problem: NavProblem | null;
    } | null>(null);
    const [attempt, setAttempt] = useState(0);
    const key = `${gameId ?? ''}:${floors.map(f => f.id).join(',')}:${assetRev}:${attempt}`;
    useEffect(() => {
        if (!gameId || unitsPerMeter === undefined || floors.length === 0) return;
        let cancelled = false;
        const q = assetRev ? `?r=${assetRev}` : '';
        const name = (id: string) => floors.find(f => f.id === id)?.name ?? id;
        void loadNavMap(
            { gameId, unitsPerMeter },
            floors.map(f => f.id),
            q,
        ).then(
            nav => !cancelled && setLoaded({ key, nav, problem: null }),
            (e: unknown) => {
                if (cancelled) return;
                console.error('walk graphs unusable', e);
                setLoaded({ key, nav: null, problem: navProblemOf(e, name) });
            },
        );
        return () => {
            cancelled = true;
        };
    }, [gameId, unitsPerMeter, floors, assetRev, key]);
    const retry = () => setAttempt(n => n + 1);
    const current = floors.length > 0 && loaded?.key === key ? loaded : null;
    return { nav: current?.nav ?? null, problem: current?.problem ?? null, retry };
}
