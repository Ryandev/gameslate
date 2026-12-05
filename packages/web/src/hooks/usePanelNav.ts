import type { PackData } from '@gameslate/sdk';
import { useEffect, useMemo, useState } from 'react';
import type { PanelId, PanelVisibility } from '../appConfig.js';
import { PANEL_ORDER, readSaved, serializePanelsHash, STORAGE_KEYS } from '../appConfig.js';
import { activePanelFromSaved, panelsFromSaved } from '../prefs.js';
import { packOffersPanel } from '../widgets/common.js';

/**
 * Which panels this screen shows, and which one is in front. A panel the game's pack doesn't offer
 * (Reference without sections, the map in a single-screen puzzle) is left out. The choice is saved
 * per device and mirrored in the URL hash.
 */
export function usePanelNav(urlPanels: PanelVisibility | undefined, pack: PackData | undefined) {
    const [panels, setPanels] = useState<PanelVisibility>(
        () => urlPanels ?? panelsFromSaved(readSaved(STORAGE_KEYS.panels)),
    );
    const [activePanel, setActivePanelState] = useState<PanelId>(() =>
        activePanelFromSaved(localStorage.getItem(STORAGE_KEYS.activePanel)),
    );
    const [openPanelOptions, setOpenPanelOptions] = useState<PanelId | null>(null);

    const panelAvailable = (p: PanelId) => packOffersPanel(pack, p);
    const enabledPanels = useMemo(
        () => PANEL_ORDER.filter(p => panels[p] && packOffersPanel(pack, p)),
        [panels, pack],
    );

    const setActivePanel = (next: PanelId) => {
        setActivePanelState(next);
        localStorage.setItem(STORAGE_KEYS.activePanel, next);
        setOpenPanelOptions(null);
    };

    /*
     * The panel in front must be one this screen shows. Only the screen moves: the saved choice
     * stays, so a game without a map doesn't turn the next game's map off the front.
     */
    const firstEnabled = enabledPanels[0];
    useEffect(() => {
        if (firstEnabled && !enabledPanels.includes(activePanel)) {
            setActivePanelState(firstEnabled);
            setOpenPanelOptions(null);
        }
    }, [panels, activePanel, enabledPanels, firstEnabled]);

    const updatePanels = (next: PanelVisibility) => {
        setPanels(next);
        localStorage.setItem(STORAGE_KEYS.panels, JSON.stringify(next));
        const { pathname, search } = window.location;
        history.replaceState(null, '', pathname + search + serializePanelsHash(next));
    };

    return {
        panels,
        updatePanels,
        panelAvailable,
        enabledPanels,
        activePanel,
        setActivePanel,
        openPanelOptions,
        setOpenPanelOptions,
    };
}
