import { describe, expect, it, vi } from 'vitest';
import type { PackTheme } from '@mabelguide/sdk';
import type { AppModel } from './hooks/useAppModel.js';
import {
    contextNotInStrip,
    guideFor,
    logoOf,
    tabIconOf,
    tabTitlesOf,
    themeShown,
} from './app-props.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt } from './testing/spoilers.js';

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
    imageExt: 'webp' | 'png' = 'webp',
): AppModel {
    return {
        pack: { title: 'A Game', theme },
        live: { gameId },
        localAssets: { icons: new Set(built), imageExt },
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
        expect(logoOf(modelWith(theme, [...built]), true)).toEqual(out);
    });

    it("ITEMS-47: the logo and a tab's icon in the game's own image format", () => {
        const png = modelWith(
            { logo: 'logo', tabIcons: { inventory: 'sword' } },
            ['logo', 'sword'],
            'game',
            'png',
        );
        expect(logoOf(png, true)?.src).toBe('/local-assets/game/icons/logo.png');
        expect(tabIconOf(png, true)('inventory')).toBe('/local-assets/game/icons/sword.png');
    });

    it("ITEMS-47: the guide's pictures in the game's own image format", () => {
        const m = {
            ...modelWith(undefined, ['gs_token'], 'game', 'png'),
            gameId: 'game',
            way: { plotRouteToLandmark: () => undefined },
            spoilers: { scope: { level: 'left' } },
            pins: { manualDoneForGame: new Set() },
        } as unknown as AppModel;
        expect(guideFor(m).iconSrc('gs_token')).toBe('/local-assets/game/icons/gs_token.png');
    });

    it('no logo with no game running', () => {
        expect(logoOf(modelWith({ logo: 'logo' }, ['logo'], null), true)).toBeNull();
    });

    /* SHELL-05 */
    it("a tab's icon shows once built; a tab the theme names nothing for keeps the app's", () => {
        const icon = tabIconOf(
            modelWith({ tabIcons: { inventory: 'sword', missions: 'star' } }, ['sword']),
            true,
        );
        expect(icon('inventory')).toBe('/local-assets/game/icons/sword.webp');
        expect(icon('missions')).toBeNull();
        expect(icon('map')).toBeNull();
    });
});

describe('SHELL-23: with no game live the stock theme shows, whatever the last game left', () => {
    const last = modelWith(
        {
            logo: 'logo',
            tabIcons: { inventory: 'sword' },
            tabTitles: { inventory: 'Items' },
            colors: { appBg: '#123456' },
        },
        ['logo', 'sword'],
    );
    it("the game's logo, tab icons, tab names and colours all go", () => {
        expect(logoOf(last, false)).toBeNull();
        expect(tabIconOf(last, false)('inventory')).toBeNull();
        expect(tabTitlesOf(last, false)).toEqual({});
        expect(themeShown(last, false)).toBeUndefined();
    });
    it("and come back with the game's stream, from the same pack", () => {
        expect(logoOf(last, true)?.alt).toBe('A Game');
        expect(tabIconOf(last, true)('inventory')).toBe('/local-assets/game/icons/sword.webp');
        expect(tabTitlesOf(last, true)).toEqual({ inventory: 'Items' });
        expect(themeShown(last, true)?.colors?.appBg).toBe('#123456');
    });
});

describe("the guide's Ask", () => {
    /* CHAT-10: exactly the question and nothing else, so no `asked: 'typed'` */
    it("CHAT-10: asks the guide's question as a suggestion and opens Chat", () => {
        const askCompanion = vi.fn(() => Promise.resolve());
        const setActivePanel = vi.fn();
        const m = {
            pack: undefined,
            gameId: 'game',
            localAssets: { icons: new Set() },
            gameState: null,
            locMap: null,
            manifest: null,
            way: { plotRouteToLandmark: () => undefined },
            spoilers: { scope: { level: 'left' } },
            pins: { manualDoneForGame: new Set() },
            nav: { enabledPanels: ['chat'] },
            setActivePanel,
            chat: { askCompanion },
        } as unknown as AppModel;
        guideFor(m).ask('Where is the hostile & item?');
        expect(askCompanion).toHaveBeenCalledWith('Where is the hostile & item?');
        expect(setActivePanel).toHaveBeenCalledWith('chat');
    });
});

describe('ITEMS-105: the guide asks for a pin with the player’s own ticks', () => {
    it.each([
        ['not ticked', [], 70],
        ['ticked', ['castle:council'], 20],
    ])('ITEMS-105: %s', (_, ticks, x) => {
        const gameState = state({ locationId: 'castle', flags: { open: false } });
        const hall = (at: number, over = {}) => pin('council', { world: [at, 0, 50], ...over });
        const halls = [hall(20, { revealWhen: { flag: 'open' } }), hall(70)];
        const m = {
            ...modelWith(undefined, []),
            gameState,
            locMap: {
                ...oneLayerMap([]),
                layers: halls.flatMap((lm, nth) => oneLayerMap([lm], `hall_${nth}`).layers),
            },
            manifest: null,
            way: { plotRouteToLandmark: () => undefined },
            spoilers: { scope: scopeAt('found', { state: gameState }) },
            pins: { manualDoneForGame: new Set(ticks) },
        } as unknown as AppModel;
        expect(guideFor(m).pinHere('council', 'castle')?.world[0]).toBe(x);
    });
});
