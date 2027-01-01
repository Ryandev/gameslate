import { useCallback, useEffect, useRef, useState } from 'react';
import { hashOfGamePlace } from '../settings/game-hash.js';
import { isSettingsHash } from '../settings/settings-route.js';
import { useSettingsAddress } from './useSettingsAddress.js';
import type { CellFocus, MapPanelProps } from '../map/map-types.js';
import { useSavedViewedArea } from './viewedAreaSaved.js';
import type { ProblemFocus } from '../problem-focus.js';

/** MAP-30: the cells a list's tap opened the map on, at the place it was tapped in. */
export type PlacedCellFocus = CellFocus & { locationId: string };

/** A plugin's card to open in Settings; `seq` makes each tap new. */
export type PluginFocus = { pluginId: string; seq: number };

/** Screen-level UI state: modals, sheets and choices that survive switching panels. */
export function useShellState() {
    /* a link to one of Settings' own addresses opens it (SETTINGS-158); a pairing link or an older
     * link's hash is none of them and is left alone */
    const [showGlobalSettings, setShowGlobalSettings] = useState(() =>
        isSettingsHash(window.location.hash),
    );
    /* Settings' front page is on screen, as Settings itself says (SETTINGS-899) */
    const [settingsFront, setSettingsFront] = useState(false);
    const openSettings = useSettingsAddress(showGlobalSettings, setShowGlobalSettings);
    const [problemFocus, setProblemFocus] = useState<ProblemFocus | null>(null);
    const openProblem = useCallback((problemId: number | null) => {
        setProblemFocus(prev => ({ problemId, seq: (prev?.seq ?? 0) + 1 }));
        setShowGlobalSettings(true);
    }, []);
    /* the focus was for that visit: Settings opened later from the cog opens as it was left */
    useEffect(() => {
        if (!showGlobalSettings) setProblemFocus(null);
    }, [showGlobalSettings]);
    /* the plugin whose card Settings opens in view, from a pause's toast or banner (SETTINGS-114, 115) */
    const [pluginFocus, setPluginFocus] = useState<PluginFocus | null>(null);
    const openPlugin = useCallback((pluginId: string) => {
        setPluginFocus(prev => ({ pluginId, seq: (prev?.seq ?? 0) + 1 }));
        setShowGlobalSettings(true);
    }, []);
    /* a link from the app to a game's own page in Settings, where its maps and build button are */
    const openGame = useCallback((gameId: string) => {
        window.location.hash = hashOfGamePlace(gameId);
        setShowGlobalSettings(true);
    }, []);
    useEffect(() => {
        if (!showGlobalSettings) setPluginFocus(null);
    }, [showGlobalSettings]);
    /* ITEMS-76: the area the Map was opened on without the player being in it; kept until they leave it */
    const [viewedArea, setViewedArea] = useSavedViewedArea();
    /* MAP-311: whether the Map follows the player now, and whether to again on coming back */
    const followMemo = useRef<NonNullable<MapPanelProps['followMemo']>>({
        now: { current: false },
        press: { current: null },
        level: { current: null },
        game: { current: null },
        resume: { current: false },
        layer: { current: null },
    });
    const [collectSheet, setCollectSheet] = useState<string | null>(null);
    const [missionsSubTab, setMissionsSubTab] = useState<'main' | 'side'>('main');
    const [cellFocus, setCellFocus] = useState<PlacedCellFocus | null>(null);
    /* numbered past a dropped focus too, so a late "centred" can't mark a later tap's */
    const focusSeq = useRef(0);
    const focusCells = useCallback((cells: readonly string[], locationId: string) => {
        focusSeq.current += 1;
        const seq = focusSeq.current;
        setCellFocus({ cells, locationId, seq, applied: false });
    }, []);
    /* MAP-30: the gold edge lasts until the next place: coming back doesn't bring it back */
    const leaveCellFocus = useCallback(
        (locationId: string) =>
            setCellFocus(prev => (prev && prev.locationId !== locationId ? null : prev)),
        [],
    );
    const markCellFocusApplied = useCallback(
        (seq: number) =>
            setCellFocus(prev => (prev && prev.seq === seq ? { ...prev, applied: true } : prev)),
        [],
    );
    useEffect(() => {
        if (!showGlobalSettings && !collectSheet) return;
        const onKey = (ev: KeyboardEvent) => {
            /* a popup or sheet that took the key first has handled it: Settings stays */
            if (ev.key !== 'Escape' || ev.defaultPrevented) return;
            setShowGlobalSettings(false);
            setCollectSheet(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [showGlobalSettings, collectSheet]);
    return {
        showGlobalSettings,
        setShowGlobalSettings,
        openSettings,
        settingsFront,
        setSettingsFront,
        problemFocus,
        openProblem,
        pluginFocus,
        openPlugin,
        openGame,
        viewedArea,
        setViewedArea,
        followMemo: followMemo.current,
        collectSheet,
        setCollectSheet,
        missionsSubTab,
        setMissionsSubTab,
        cellFocus,
        focusCells,
        leaveCellFocus,
        markCellFocusApplied,
    };
}
