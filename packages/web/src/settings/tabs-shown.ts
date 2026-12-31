import { z } from 'zod';
import { PANEL_ORDER, type PanelId } from './appConfig.js';

/* Which of a game's tabs show on this device (SETTINGS-862 to 868): one saved list of the tabs the
 * player hid, the same for every game, and whether an AI is set up (Chat waits for one). */

export interface TabRules {
    /** the tabs the player switched off; Chat's own "not yet" is `aiSetUp`, never kept here */
    hidden: readonly PanelId[];
    aiSetUp: boolean;
}

/** No rule: every tab the game offers shows. For a caller that has none (a test, the demo). */
export const NO_TAB_RULES: TabRules = { hidden: [], aiSetUp: true };

/** The saved list of hidden tabs: what names a tab is kept, the rest is dropped, so anything
 * missing or unreadable means the player hid nothing (SETTINGS-863). */
export function hiddenTabsFromSaved(raw: unknown): PanelId[] {
    const items = z.array(z.unknown()).catch([]).parse(raw);
    return PANEL_ORDER.filter(tab => items.includes(tab));
}

const isShown = (tab: PanelId, rules: TabRules): boolean =>
    !rules.hidden.includes(tab) && (tab !== 'chat' || rules.aiSetUp);

/**
 * The tabs the bar shows, in the usual order: what the game offers, less what the player hid and
 * Chat while no AI is set up. A game left with none shows its first tab: one tab always stays on
 * (SETTINGS-864).
 */
export function tabsShown(offered: readonly PanelId[], rules: TabRules): PanelId[] {
    const shown = offered.filter(tab => isShown(tab, rules));
    const [first] = offered;
    return shown.length === 0 && first !== undefined ? [first] : shown;
}

export interface TabRow {
    id: PanelId;
    shown: boolean;
    /** the one tab left: its switch can't be turned off (SETTINGS-864) */
    last: boolean;
    /** Chat while no AI is set up: no switch, a link to set one up (SETTINGS-867) */
    waitingForAi: boolean;
}

/** One row for each tab the game offers, for the Tabs page. */
export function tabRows(offered: readonly PanelId[], rules: TabRules): TabRow[] {
    const shown = tabsShown(offered, rules);
    return offered.map(id => ({
        id,
        shown: shown.includes(id),
        last: shown.length === 1 && shown[0] === id,
        waitingForAi: id === 'chat' && !rules.aiSetUp,
    }));
}

/** The hidden list after the switch of `tab` is pressed. */
export const toggledHidden = (hidden: readonly PanelId[], tab: PanelId): PanelId[] =>
    PANEL_ORDER.filter(p => (p === tab) !== hidden.includes(p));
