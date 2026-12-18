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
export function useGuideTabs(gameId: string | null): GuideTabs {
    const api = useGuides(gameId);
    const [openId, openGuide] = useState<string | null>(null);
    const [adding, setAdding] = useState(false);
    return {
        ...api,
        open: api.guides.find(g => g.id === openId) ?? null,
        openGuide,
        adding,
        setAdding,
        remove: async id => {
            openGuide(null);
            await api.remove(id);
        },
    };
}
