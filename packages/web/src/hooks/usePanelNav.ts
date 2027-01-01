import type { GameState, PackData } from '@mabelguide/sdk';
import { useEffect, useMemo, useState } from 'react';
import type { PanelId } from '../settings/appConfig.js';
import { PANEL_ORDER, STORAGE_KEYS } from '../settings/appConfig.js';
import { activePanelFromSaved } from '../settings/prefs.js';
import { NO_TAB_RULES, tabsShown, type TabRules } from '../settings/tabs-shown.js';
import { packOffersPanel } from '../widgets/common.js';

/**
 * The pages this game offers, and which one is in front. Every screen shows every page the pack
 * offers (Reference without sections, or the map in a single-screen puzzle, is left out); the page
 * in front is saved per device.
 */
export function usePanelNav(
    pack: PackData | undefined,
    actorNotesBuilt: boolean,
    gameState: GameState | null = null,
    tabRules: TabRules = NO_TAB_RULES,
) {
    const [activePanel, setActivePanelState] = useState<PanelId>(() =>
        activePanelFromSaved(localStorage.getItem(STORAGE_KEYS.activePanel)),
    );
    const [openPanelOptions, setOpenPanelOptions] = useState<PanelId | null>(null);

    const offeredPanels = useMemo(
        () => PANEL_ORDER.filter(p => packOffersPanel(pack, p, actorNotesBuilt, gameState)),
        [pack, actorNotesBuilt, gameState],
    );
    /* what the player hid, and Chat before an AI is set up, are left out of the bar (SETTINGS-863) */
    const { hidden, aiSetUp } = tabRules;
    const enabledPanels = useMemo(
        () => tabsShown(offeredPanels, { hidden, aiSetUp }),
        [offeredPanels, hidden, aiSetUp],
    );

    const setActivePanel = (next: PanelId) => {
        setActivePanelState(next);
        localStorage.setItem(STORAGE_KEYS.activePanel, next);
        setOpenPanelOptions(null);
    };

    /*
     * The panel in front must be one this game offers. Only the screen moves: the saved choice
     * stays, so a game without a map doesn't turn the next game's map off the front.
     */
    const firstEnabled = enabledPanels[0];
    useEffect(() => {
        if (firstEnabled && !enabledPanels.includes(activePanel)) {
            setActivePanelState(firstEnabled);
            setOpenPanelOptions(null);
        }
    }, [activePanel, enabledPanels, firstEnabled]);

    return {
        offeredPanels,
        enabledPanels,
        activePanel,
        setActivePanel,
        openPanelOptions,
        setOpenPanelOptions,
    };
}
