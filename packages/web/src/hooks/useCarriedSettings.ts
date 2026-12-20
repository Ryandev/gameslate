import { useEffect, useMemo } from 'react';

import { applyInitialUrl } from '../settings/appConfig.js';
import { applyCarriedSettings, CARRY_KEPT, CARRY_UNREADABLE } from '../banners/hostSwitch.js';

/**
 * On arrival, once: stores what a `#carry=…` brought and tidies the address, and says so when the
 * link couldn't be read (SETTINGS-27) or this address keeps its own settings (PAIRING-45). Call it before any hook that reads the stored settings.
 */
export function useCarriedSettings(flashToast: (msg: string) => void): void {
    const carried = useMemo(() => {
        const result = applyCarriedSettings();
        applyInitialUrl();
        return result;
    }, []);
    useEffect(() => {
        if (carried === 'unreadable') flashToast(CARRY_UNREADABLE);
        if (carried === 'kept') flashToast(CARRY_KEPT);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
    }, [carried]);
}
