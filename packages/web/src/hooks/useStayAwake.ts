import { useEffect, useRef, useState } from 'react';
import type { PanelId } from '../settings/appConfig.js';
import { ScreenStayAwake } from '../wakelock.js';

/**
 * Keeps the screen on. Turns itself on when this screen shows only the Map (a tablet on a stand),
 * retrying on the first tap because browsers only grant a wake lock after a user gesture.
 */
export function useStayAwake(enabledPanels: readonly PanelId[]) {
    const [stayAwakeOn, setStayAwakeOn] = useState(false);
    const stayAwakeRef = useRef<ScreenStayAwake | null>(null);
    const lock = () => (stayAwakeRef.current ??= new ScreenStayAwake());

    const mapOnly = enabledPanels.length === 1 && enabledPanels[0] === 'map';
    useEffect(() => {
        if (!mapOnly || stayAwakeOn) return;
        const tryEnable = async () => {
            const ok = await (stayAwakeRef.current ??= new ScreenStayAwake()).enable();
            if (ok) setStayAwakeOn(true);
        };
        void tryEnable();
        const onFirstTap = () => {
            void tryEnable();
            window.removeEventListener('pointerdown', onFirstTap);
        };
        window.addEventListener('pointerdown', onFirstTap, { once: true });
        return () => window.removeEventListener('pointerdown', onFirstTap);
    }, [mapOnly, stayAwakeOn]);

    const toggleStayAwake = async () => {
        if (stayAwakeOn) {
            lock().disable();
            setStayAwakeOn(false);
        } else {
            setStayAwakeOn(await lock().enable());
        }
    };
    return { stayAwakeOn, toggleStayAwake };
}
