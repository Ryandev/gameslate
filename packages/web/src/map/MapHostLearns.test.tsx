import type { EnemyActor, GameState } from '@mabelguide/sdk';
import { describe, expect, it, vi } from 'vitest';
import type { AppModel } from '../hooks/useAppModel.js';
import { state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt } from '../testing/spoilers.js';
import { MapHost } from './MapSlot.js';

/* MAP-376: the game's health is learned where the state arrives, which is the app, not the Map
 * panel: a panel mounted only while the Map tab is shown would miss every state before. */

vi.mock('./MapPanel.js', () => ({
    MapPanel: (p: { givesHealth?: boolean }) => (
        <div data-testid="panel">{String(p.givesHealth)}</div>
    ),
}));
vi.mock('../hooks/useMapCellMarks.js', () => ({ useMapCellMarks: () => ({}) }));
vi.mock('../hooks/useViewedArea.js', () => ({
    useViewedAreaOf: () => null,
    useLeaveViewedAreaOf: () => undefined,
}));

const zombie = (): EnemyActor => ({
    id: 'z',
    label: 'Zombie',
    x: 1,
    y: 0,
    z: 1,
    health: { left: 5, full: 5 },
});
const noop = () => undefined;
const model = (gameId: string, gameState: GameState): AppModel =>
    ({
        prefs: { mapOptions: {}, setMapOptions: noop },
        live: { positionRef: { current: null }, trailRef: { current: [] } },
        gameId,
        gameState,
        pack: undefined,
        pinRules: [],
        pinCategories: [],
        nav: { openPanelOptions: null, setOpenPanelOptions: noop },
        localAssets: {
            maps: new Set(),
            meshes: new Set(),
            navs: new Set(),
            rev: 0,
            imageExt: 'webp',
            actors: new Set(),
            icons: new Set(),
        },
        loc: { activeObjectiveIds: new Set(), difficultyUnknown: false },
        locMap: { layers: [] },
        pins: { manualDoneForGame: new Set(), customPinsForLocation: [] },
        nudge: { nudgeCard: null },
        way: {},
        spot: {},
        shell: { followMemo: {} },
        spoilers: { scope: scopeAt('all') },
    }) as unknown as AppModel;

describe('MAP-376: health is learned while the Map is not shown', () => {
    const place = { title: 'Street' };
    const says = (r: ReturnType<typeof render>) =>
        r.container.querySelector('[data-testid="panel"]')?.textContent;

    it('MAP-376: states with health arrive on another tab, then the Map is shown in a room with no enemies: the game gave health', () => {
        const draw = (gameState: GameState, shown: boolean) => (
            <MapHost m={model('host-a', gameState)} place={place} shown={shown} />
        );
        const r = render(draw(state({ enemies: [zombie()] }), false));
        r.rerender(draw(state({ enemies: [zombie()] }), false));
        r.rerender(draw(state({ enemies: [] }), true));
        expect(says(r)).toBe('true');
    });

    it('MAP-376: another game, with its first state without health, is not said to give it, and the first stays learned', () => {
        const draw = (gameId: string, gameState: GameState) => (
            <MapHost m={model(gameId, gameState)} place={place} shown={true} />
        );
        const a = render(draw('host-b', state({ enemies: [zombie()] })));
        a.rerender(draw('host-b', state({ enemies: [] })));
        expect(says(a)).toBe('true');
        a.rerender(draw('host-c', state({ enemies: [] })));
        expect(says(a)).toBe('false');
        a.rerender(draw('host-b', state({ enemies: [] })));
        expect(says(a)).toBe('true');
    });
});
