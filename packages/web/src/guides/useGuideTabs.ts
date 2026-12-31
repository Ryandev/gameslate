import { useEffect, useState } from 'react';
import { reloadDocument } from '../connection/reload-document.js';
import { reloadIsHeld } from '../session/reloadHold.js';
import { forgetGuide, rememberedGuide, rememberGuide } from './guideToShow.js';
import { opensInFrame, type Guide } from './guides.js';
import { useGuides, type GuidesApi } from './useGuides.js';

export interface GuideTabs extends Omit<GuidesApi, 'add'> {
    /** the id asked for, its guide listed yet or not */
    openId: string | null;
    /** the guide whose page is in front, or null */
    open: Guide | null;
    openGuide: (id: string | null) => void;
    /** saves a guide and opens it, loading the page again where its site needs that; false: refused */
    add: (url: string, name: string) => Promise<boolean>;
    /** loads the page again and comes back on this guide (GUIDES-20) */
    loadFor: (id: string) => void;
    /** whether the add box is up */
    adding: boolean;
    setAdding: (adding: boolean) => void;
}

/** The game's guides with what the shell tracks of them: the one in front and the add box. */
export function useGuideTabs(gameId: string | null, readAgain: number): GuideTabs {
    const api = useGuides(gameId, readAgain);
    const [openId, setOpenId] = useState<string | null>(rememberedGuide);
    /* for this one load: cleared here, not as it is read, for StrictMode reads it twice */
    useEffect(forgetGuide, []);
    const [adding, setAdding] = useState(false);
    /* a failed removal is said on its own guide's page, and left behind with it (GUIDES-11) */
    const openGuide = (id: string | null) => {
        if (id !== openId) api.clearErrors();
        setOpenId(id);
    };
    const loadFor = (id: string) => {
        rememberGuide(id);
        reloadDocument();
    };
    return {
        ...api,
        openId,
        open: api.guides.find(g => g.id === openId) ?? null,
        openGuide,
        loadFor,
        /* only the add loads the page by itself, never what the page finds as it loads, so it can't
         * loop (GUIDES-21); with something half done the player presses for it (SHELL-65) */
        add: async (url, name) => {
            const added = await api.add(url, name);
            if (added === null) return false;
            openGuide(added.guide.id);
            if (added.needsReload && opensInFrame(added.guide) && !reloadIsHeld())
                loadFor(added.guide.id);
            return true;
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
