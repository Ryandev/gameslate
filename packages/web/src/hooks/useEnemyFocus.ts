import { useCallback, useEffect, useRef, useState } from 'react';
import type { PanelId } from '../settings/appConfig.js';
import { pickChoice, type FilterPicks } from '../widgets/actorFilters.js';
import type { ActorFilter } from '@gameslate/sdk';

/** The enemy an item's "Dropped by" name asked Ref to open, and the press's number so asking the
 * same one again opens it again (ITEMS-94). */
export interface EnemyFocus {
    key: string;
    seq: number;
}

/** A name in an item's "Dropped by" line brings the Ref page to the front and asks it to open that
 * enemy's entry. `showEnemy` is null where the pack has no enemy list to open it in. */
export function useEnemyFocus(setActivePanel: (p: PanelId) => void, canShow: boolean) {
    const [enemyFocus, setEnemyFocus] = useState<EnemyFocus | null>(null);
    const show = useCallback(
        (key: string) => {
            setEnemyFocus(prev => ({ key, seq: (prev?.seq ?? 0) + 1 }));
            setActivePanel('reference');
        },
        [setActivePanel],
    );
    /* the list that opened it hands the ask back: a later visit to Ref forces nothing */
    const enemyApplied = useCallback(() => setEnemyFocus(null), []);
    return { enemyFocus, showEnemy: canShow ? show : null, enemyApplied };
}

/** An enemy list's own state: which enemy is open, and the chips picked (kept while the page is
 * open, QUEST-23). A name's ask (ITEMS-94) opens that enemy with the explicit "All" held (an empty
 * set would read as never tapped, and a `startsOnHere` chip would hide an enemy of another area:
 * ITEMS-97), and opens the section first when it is closed (`onToggle` takes the state it is in);
 * each ask counts, so one that was closed since opens again. */
export function useActorListState(
    list: {
        focus?: EnemyFocus | null | undefined;
        bare?: boolean | undefined;
        open: boolean;
        onToggle: (open: boolean) => void;
        /** the ask is applied: the app drops it */
        onFocusApplied?: (() => void) | undefined;
    },
    filters: readonly ActorFilter[],
) {
    const [openKey, setOpenKey] = useState<string | null>(null);
    const [picks, setPicks] = useState<FilterPicks>({});
    const latest = useRef({ list, filters });
    latest.current = { list, filters };
    const key = list.focus?.key ?? null;
    const seq = list.focus?.seq ?? 0;
    useEffect(() => {
        if (key === null) return;
        setPicks(pickChoice(latest.current.filters, null));
        setOpenKey(key);
        const s = latest.current.list;
        if (s.bare !== true && !s.open) s.onToggle(s.open);
        s.onFocusApplied?.();
    }, [key, seq]);
    return { openKey, setOpenKey, picks, setPicks };
}
