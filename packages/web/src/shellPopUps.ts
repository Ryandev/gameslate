import { useState } from 'react';
import type { AppModel } from './hooks/useAppModel.js';
import { useGivenUp, SPOILER_WAIT_MS } from './hooks/useGivenUp.js';
import { isGuidePage } from './guides/guides.js';
import { buildWanted, useBuildAsked, useBuildSaid } from './panels/BuildQuestionSlot.js';
import { readPopUpFor } from './panels/readQuestionRules.js';
import type { Page } from './panels/ShellChrome.js';
import { spoilerQuestionFor } from './spoilers/SpoilerSlots.js';

/** Whether the spoiler question still waits to be decided (FIRSTRUN-21): the PC has not said who
 * this page is, or, for a page that may answer, whether it asks to build; for `SPOILER_WAIT_MS` at
 * most, so a PC that never answers leaves no blank page. */
function useSpoilerWait(
    m: AppModel,
    at: { live: boolean; mayChange: boolean; known: boolean; hold: boolean; due: boolean },
): boolean {
    const buildSaid = useBuildSaid();
    const unsaid = !at.known || (buildWanted(m, at.live) && at.mayChange && !at.hold && !buildSaid);
    /* the time runs while the Map is in front: a player in Settings is not left waiting */
    return useGivenUp(at.due && unsaid && !at.hold, SPOILER_WAIT_MS);
}

/** Which pop-up is up (so the .local toast waits, SHELL-22), and where the build question waits:
 * another pop-up is up, or the page in front is not the game's (Settings, Chat, a guide). */
export function usePopUps(
    m: AppModel,
    at: {
        live: boolean;
        adding: boolean;
        page: Page | null;
        mayChange: boolean;
        /** the PC has said who this page is */
        known: boolean;
    },
) {
    const { live, adding, page, mayChange } = at;
    const buildAsked = useBuildAsked();
    const spoilerDue = live && spoilerQuestionFor(m) !== null;
    const away = page === 'settings' || page === 'chat' || (page !== null && isGuidePage(page));
    const [readAway, onReadAway] = useState<string | null>(null);
    /* the read and build pop-ups wait for another page or pop-up of the player's, not for the
     * spoiler question: that one comes after both (FIRSTRUN-17), though the game's own pages wait
     * for its answer (SPOILERS-03) */
    const hold = adding || away;
    /* the read question's pop-up, from the same facts the banners draw it by (FIRSTRUN-17) */
    const readAsked =
        readPopUpFor({ consent: m.live.consent, mayChange, hold, away: readAway }) !== null;
    /* the spoiler question comes after the other two (FIRSTRUN-17): it waits on the pages that hold
     * them (FIRSTRUN-20), and, decided in this render, until the PC has said who this page is and
     * whether it asks to build, for a stated time at most (FIRSTRUN-21) */
    const waiting = useSpoilerWait(m, { ...at, hold, due: spoilerDue });
    const spoilerAsked = spoilerDue && !hold && !waiting && !readAsked && !buildAsked;
    return {
        popUpOpen: spoilerAsked || (live && adding) || buildAsked || readAsked,
        hold,
        spoilerAsked,
        readAway,
        onReadAway,
    };
}
