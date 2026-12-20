import { act } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../settings/appConfig.js';
import { levelFor, SPOILERS_KEY } from '../spoilers/spoiler-prefs.js';
import { renderHook } from '../testing/renderHook.js';
import { useDevicePrefs } from './useDevicePrefs.js';

describe('SPOILERS-04: the level migrated from the old switches is saved at once', () => {
    beforeEach(() => localStorage.clear());

    it('keeps it after the options are saved again without the old switches', () => {
        /* both saved off: "Everything", where the old switches alone would now give the default */
        localStorage.setItem(
            STORAGE_KEYS.inventoryOptions,
            JSON.stringify({ hideNotFound: false }),
        );
        localStorage.setItem(
            STORAGE_KEYS.missionsOptions,
            JSON.stringify({ hideNotReached: false }),
        );
        const first = renderHook(() => useDevicePrefs());
        expect(levelFor(first.result.current.spoilers, 'g')).toBe('all');
        expect(localStorage.getItem(SPOILERS_KEY)).not.toBeNull();
        /* saving any option writes it without the retired switch */
        act(() => {
            const prefs = first.result.current;
            prefs.setInventoryOptions({ ...prefs.inventoryOptions, equippedFirst: false });
        });
        act(() => {
            const prefs = first.result.current;
            prefs.setMissionsOptions({ ...prefs.missionsOptions });
        });
        expect(localStorage.getItem(STORAGE_KEYS.inventoryOptions)).not.toContain('hideNotFound');
        expect(localStorage.getItem(STORAGE_KEYS.missionsOptions)).not.toContain('hideNotReached');
        first.unmount();
        const next = renderHook(() => useDevicePrefs());
        expect(levelFor(next.result.current.spoilers, 'g')).toBe('all');
        next.unmount();
    });
});
