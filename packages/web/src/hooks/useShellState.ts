import { useEffect, useState } from 'react';
import type { SharePreset } from '../appConfig.js';

/** Screen-level UI state: modals, sheets and choices that survive switching panels. */
export function useShellState() {
    const [showGlobalSettings, setShowGlobalSettings] = useState(false);
    const [collectSheet, setCollectSheet] = useState<string | null>(null);
    const [showAdvancedAi, setShowAdvancedAi] = useState(false);
    const [sharePreset, setSharePreset] = useState<SharePreset>('chat');
    const [missionsSubTab, setMissionsSubTab] = useState<'main' | 'side'>('main');
    useEffect(() => {
        if (!showGlobalSettings && !collectSheet) return;
        const onKey = (ev: KeyboardEvent) => {
            if (ev.key !== 'Escape') return;
            setShowGlobalSettings(false);
            setCollectSheet(null);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [showGlobalSettings, collectSheet]);
    return {
        showGlobalSettings,
        setShowGlobalSettings,
        collectSheet,
        setCollectSheet,
        showAdvancedAi,
        setShowAdvancedAi,
        sharePreset,
        setSharePreset,
        missionsSubTab,
        setMissionsSubTab,
    };
}
