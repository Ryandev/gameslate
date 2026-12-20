import { afterEach, describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { CARRY_KEPT, CARRY_UNREADABLE } from '../banners/hostSwitch.js';
import { renderHook } from '../testing/renderHook.js';
import { useCarriedSettings } from './useCarriedSettings.js';
import { useToast } from './useToast.js';

/* the toast the page shows on arrival, as useAppModel wires it */
function useArrivalToast(): string | null {
    const { toastMsg, flashToast } = useToast();
    useCarriedSettings(flashToast);
    return toastMsg;
}

const arriveAt = (url: string) => history.replaceState(null, '', url);

describe('arriving with a settings carry link', () => {
    afterEach(() => {
        arriveAt('/');
        localStorage.clear();
    });

    it("SETTINGS-27: a link that can't be read leaves the address, and the page says so", () => {
        arriveAt('/#carry=%7Bnope');
        const { result } = renderHook(useArrivalToast);
        expect(result.current).toBe(CARRY_UNREADABLE);
        expect(window.location.hash).toBe('');
    });

    it('SETTINGS-27: a link it reads arrives without a word', () => {
        arriveAt(
            `/#${new URLSearchParams({ carry: JSON.stringify({ [STORAGE_KEYS.activePanel]: 'map' }) })}`,
        );
        const { result } = renderHook(useArrivalToast);
        expect(result.current).toBeNull();
        expect(localStorage.getItem(STORAGE_KEYS.activePanel)).toBe('map');
    });

    it('PAIRING-45: a link into an app already in use changes nothing, and the page says so', () => {
        localStorage.setItem(STORAGE_KEYS.activePanel, 'items');
        arriveAt(
            `/#${new URLSearchParams({ carry: JSON.stringify({ [STORAGE_KEYS.activePanel]: 'map' }) })}`,
        );
        const { result } = renderHook(useArrivalToast);
        expect(result.current).toBe(CARRY_KEPT);
        expect(localStorage.getItem(STORAGE_KEYS.activePanel)).toBe('items');
        expect(window.location.hash).toBe('');
    });
});
