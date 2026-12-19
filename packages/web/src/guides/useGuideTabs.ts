import { useState } from 'react';
import { useGuides, type GuidesApi } from './useGuides.js';
import type { Guide } from './guides.js';

export interface GuideTabs extends GuidesApi {
    /** the guide whose page is in front, or null */
    open: Guide | null;
    openGuide: (id: string | null) => void;
    /** whether the add box is up */
    adding: boolean;
    setAdding: (adding: boolean) => void;
}

/** The game's guides with what the shell tracks of them: the one in front and the add box. */
export function useGuideTabs(gameId: string | null, readAgain: number): GuideTabs {
    const api = useGuides(gameId, readAgain);
    const [openId, setOpenId] = useState<string | null>(null);
    const [adding, setAdding] = useState(false);
    return {
        ...api,
        open: api.guides.find(g => g.id === openId) ?? null,
        /* a failed removal is said on its own guide's page, and left behind with it (GUIDES-11) */
        openGuide: id => {
            if (id !== openId) api.clearErrors();
            setOpenId(id);
        },
        adding,
        /* a fresh box shows no old failure */
        setAdding: next => {
            if (next) api.clearErrors();
            setAdding(next);
        },
        /* the page closes only once the PC has removed the guide: a failure stays where it was seen */
        remove: async id => {
            const removed = await api.remove(id);
            /* the player may have moved on to another guide while the PC was removing this one */
            if (removed) setOpenId(now => (now === id ? null : now));
            return removed;
        },
    };
}
