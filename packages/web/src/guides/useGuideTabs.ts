import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { keepDraft } from '../chat/draftKept.js';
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
    /** saves a guide and opens it, loading the page again where its site needs that; true when the box
     * that sent it is done with: not after a refusal, nor once the player has closed that box */
    add: (url: string, name: string) => Promise<boolean>;
    /** loads the page again and comes back on this guide (GUIDES-20) */
    loadFor: (id: string) => void;
    /** whether the add box is up */
    adding: boolean;
    setAdding: (adding: boolean) => void;
    /** the box left the screen without being closed (the game stopped or changed): it is closed, and its
     * add is no longer its own */
    boxGone: () => void;
}

/** The game's guides with what the shell tracks of them: the one in front and the add box. `draft` is
 * the Chat message not sent yet, kept over the load a guide asks for. */
export function useGuideTabs(gameId: string | null, readAgain: number, draft: string): GuideTabs {
    const api = useGuides(gameId, readAgain);
    const [openId, setOpenId] = useState<string | null>(rememberedGuide);
    /* for this one load: cleared here, not as it is read, for StrictMode reads it twice */
    useEffect(forgetGuide, []);
    const [adding, setAdding] = useState(false);
    /* counts the box's openings and closings, so an answer knows whether its own box is still up */
    const boxes = useRef(0);
    /* a box that is up goes with the slot that shows it, and with the game it was opened for: what
     * returns is closed, and an add still out is no longer its own (GUIDES-20) */
    const boxGone = useCallback(() => {
        boxes.current += 1;
        setAdding(false);
    }, []);
    const shownFor = useRef(gameId);
    useLayoutEffect(() => {
        if (shownFor.current === gameId) return;
        shownFor.current = gameId;
        boxGone();
    }, [gameId, boxGone]);
    /* a failed removal is said on its own guide's page, and left behind with it (GUIDES-11) */
    const openGuide = (id: string | null) => {
        if (id !== openId) api.clearErrors();
        setOpenId(id);
    };
    const loadFor = (id: string) => {
        rememberGuide(id);
        keepDraft(draft);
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
            const box = boxes.current;
            const stillUp = () => boxes.current === box;
            const added = await api.add(url, name, stillUp);
            /* closed while the PC was asking the site: the guide is only listed, wherever the player
             * is by now, and a box opened since is not this add's to close */
            if (added === null || !stillUp()) return false;
            openGuide(added.guide.id);
            if (added.needsReload && opensInFrame(added.guide) && !reloadIsHeld())
                loadFor(added.guide.id);
            return true;
        },
        adding,
        /* a fresh box shows no old failure */
        setAdding: next => {
            if (next) api.clearErrors();
            /* only a real change is a new box: "+" pressed behind an open one is not */
            if (next !== adding) boxes.current += 1;
            setAdding(next);
        },
        boxGone,
        /* the page closes only once the PC has removed the guide: a failure stays where it was seen */
        remove: async id => {
            const removed = await api.remove(id);
            /* the player may have moved on to another guide while the PC was removing this one */
            if (removed) setOpenId(now => (now === id ? null : now));
            return removed;
        },
    };
}
