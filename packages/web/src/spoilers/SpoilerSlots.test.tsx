import { describe, expect, it } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { levelFor, type SpoilerPrefs } from './spoiler-prefs.js';
import { spoilerSettingsOf } from './SpoilerSlots.js';

/* the shell's wiring of Settings → Spoilers: what a press stores, with and without a game */
function modelWith(start: SpoilerPrefs, gameId: string | null) {
    const saved: { value: SpoilerPrefs } = { value: start };
    const m = {
        gameId,
        manifest: undefined,
        pack: undefined,
        prefs: {
            spoilers: start,
            updateSpoilers: (f: (prev: SpoilerPrefs) => SpoilerPrefs) => {
                saved.value = f(saved.value);
            },
        },
    } as unknown as AppModel;
    return { settings: spoilerSettingsOf(m), saved };
}

describe('Settings → Spoilers wiring', () => {
    const start: SpoilerPrefs = {
        startLevel: 'left',
        games: { own: { level: 'all', reveals: ['a'] } },
    };

    it('SETTINGS-661, SETTINGS-662: with no game playing a press sets the starting level, and a game already set keeps its own level and reveals', () => {
        const { settings, saved } = modelWith(start, null);
        expect(settings.gameTitle).toBeNull();
        expect(settings.level).toBe('left');
        settings.onLevel('found');
        expect(saved.value.startLevel).toBe('found');
        expect(levelFor(saved.value, 'own')).toBe('all');
        expect(saved.value.games.own?.reveals).toEqual(['a']);
        expect(levelFor(saved.value, 'never-set')).toBe('found');
    });

    it('SETTINGS-661: with a game playing a press still sets only that game', () => {
        const { settings, saved } = modelWith(start, 'own');
        settings.onLevel('found');
        expect(saved.value.startLevel).toBe('left');
        expect(levelFor(saved.value, 'own')).toBe('found');
    });
});
