import { describe, expect, it } from 'vitest';
import type { PackTheme } from '@gameslate/sdk';
import type { AppModel } from './hooks/useAppModel.js';
import { contextNotInStrip, logoOf, tabIconOf } from './app-props.js';

describe('ITEMS-09: contextNotInStrip', () => {
    it.each([
        ['no strip: the label shows', 'Adult', null, 'Adult'],
        ['the strip says it: dropped', 'Day 1', { label: 'Day 1', right: '06:00' }, ''],
        ['in another case or field', 'Day 1', { label: 'Clock', detail: 'DAY 1 · 06:00' }, ''],
        ['the strip says something else', 'Adult', { label: 'Day 1' }, 'Adult'],
        ['no label', '', { label: 'Day 1' }, ''],
    ])('%s', (_name, label, strip, out) => {
        expect(contextNotInStrip(label, strip)).toBe(out);
    });
});

/* only what logoOf and tabIconOf read: the pack's theme, the live game and the icons built */
function modelWith(
    theme: PackTheme | undefined,
    built: string[],
    gameId: string | null = 'game',
): AppModel {
    return {
        pack: { title: 'A Game', theme },
        live: { gameId },
        localAssets: { icons: new Set(built) },
    } as unknown as AppModel;
}

describe("the header's logo and tab icons come from the theme, once the player's assets have them", () => {
    it.each([
        ['no logo in the theme', undefined, ['logo'], null],
        ["the theme's logo, not built yet", { logo: 'logo' }, [], null],
        [
            "the theme's logo, built",
            { logo: 'logo' },
            ['logo'],
            { src: '/local-assets/game/icons/logo.webp', alt: 'A Game' },
        ],
    ] as const)('logo: %s', (_name, theme, built, out) => {
        expect(logoOf(modelWith(theme, [...built]))).toEqual(out);
    });

    it('no logo with no game running', () => {
        expect(logoOf(modelWith({ logo: 'logo' }, ['logo'], null))).toBeNull();
    });

    /* SHELL-05 */
    it("a tab's icon shows once built; a tab the theme names nothing for keeps the app's", () => {
        const icon = tabIconOf(
            modelWith({ tabIcons: { inventory: 'sword', missions: 'star' } }, ['sword']),
        );
        expect(icon('inventory')).toBe('/local-assets/game/icons/sword.webp');
        expect(icon('missions')).toBeNull();
        expect(icon('map')).toBeNull();
    });
});
