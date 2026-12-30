import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import type { Condition, GameState, Position3D, SpoilerLevel } from '@mabelguide/sdk';
import { MapFloorPicker } from './MapFloorPicker.js';
import { MapPanel } from './MapPanel.js';
import { floorsDrawn } from '../spoilers/floorSpoilers.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, packData, pos, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* SPOILERS-36: a floor's reveal keeps its button off the Map's floor list below level 3. */

const UNLOCKED: Condition = { flag: 'unlocked' };

/* three floors: the first and last have no reveal, the middle one waits for the flag */
function floorsWith(reveal: Condition | undefined) {
    const map = oneLayerMap([]);
    const [base] = map.layers;
    if (!base) throw new Error('no layer');
    return {
        ...map,
        layers: [
            { ...base, id: 'main', name: 'Main stage' },
            { ...base, id: 'bonus', name: 'Secret stage', revealWhen: reveal },
            { ...base, id: 'last', name: 'Last stage' },
        ],
    };
}

function buttons(level: SpoilerLevel, flags: Record<string, boolean>, reveal = UNLOCKED) {
    const gameState = state({ position: null, flags });
    const r = render(
        underSpoilers(
            <MapPanel {...props({ gameState, mapConfig: floorsWith(reveal) })} />,
            scopeAt(level, { state: gameState }),
        ),
    );
    return [...r.container.querySelectorAll('button.fl-btn')].map(b => b.textContent);
}

describe('SPOILERS-36: the Map draws a floor by its reveal', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each<[SpoilerLevel, Record<string, boolean>, string[]]>([
        ['found', {}, ['Main stage', 'Last stage']],
        ['left', {}, ['Main stage', 'Last stage']],
        ['left', { unlocked: false }, ['Main stage', 'Last stage']],
        ['left', { unlocked: true }, ['Main stage', 'Secret stage', 'Last stage']],
        ['found', { unlocked: true }, ['Main stage', 'Secret stage', 'Last stage']],
        ['all', {}, ['Main stage', 'Secret stage', 'Last stage']],
    ])('at level %s with flags %j, the buttons are %j', (level, flags, names) => {
        expect(buttons(level, flags)).toEqual(names);
    });

    it('leaves a floor out of the dropdown too, so no option names it', () => {
        const gameState = state({ position: null });
        const listed = floorsDrawn(floorsWith(UNLOCKED).layers, ['main'], {
            level: 'left',
            state: gameState,
        });
        const r = render(
            <MapFloorPicker
                floors={listed}
                activeFloorId="main"
                onSelectFloor={() => undefined}
                placeTitle="Place"
                watchFit={(_, onChange) => {
                    onChange(false);
                    return () => undefined;
                }}
            />,
        );
        const options = [...r.container.querySelectorAll('select.fl-select option')];
        expect(options.map(o => o.textContent)).toEqual(['Main stage', 'Last stage']);
    });

    /* the floors by priority: the gated one is what the map opens on with no position */
    const onFloors = (gameState: GameState, positionAt: Position3D | null) => {
        const gated = floorsWith(UNLOCKED);
        const layers = gated.layers.map((l, i) => ({
            ...l,
            priority: l.id === 'bonus' ? 0 : i + 1,
            yRange: l.id === 'bonus' ? ([100, 200] as [number, number]) : undefined,
        }));
        return render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState,
                        mapConfig: { ...gated, layers },
                        positionRef: { current: positionAt },
                    })}
                />,
                scopeAt('left', { state: gameState }),
            ),
        );
    };
    const tabs = (r: ReturnType<typeof render>) => [
        ...r.container.querySelectorAll('button.fl-btn'),
    ];

    it('opens on the first floor not withheld when no position is known', () => {
        const r = onFloors(state({ position: null }), null);
        const active = tabs(r).filter(b => b.classList.contains('active'));
        expect(active.map(b => b.textContent)).toEqual(['Main stage']);
    });

    it('keeps the button of the floor the player stands on while they look at another', () => {
        const at = pos(0, 150, 0);
        const r = onFloors(state({ position: at }), at);
        expect(tabs(r).map(b => b.textContent)).toEqual([
            'Main stage',
            'Secret stage',
            'Last stage',
        ]);
        const main = tabs(r).find(b => b.textContent === 'Main stage');
        void act(() => main?.dispatchEvent(new MouseEvent('click', { bubbles: true })));
        expect(tabs(r).map(b => b.textContent)).toEqual([
            'Main stage',
            'Secret stage',
            'Last stage',
        ]);
        expect(
            tabs(r)
                .filter(b => b.classList.contains('active'))
                .map(b => b.textContent),
        ).toEqual(['Main stage']);
    });
});

describe('SPOILERS-36: floorsDrawn', () => {
    const floors = floorsWith(UNLOCKED).layers;
    const ids = (level: SpoilerLevel, shown: string, flags = {}) =>
        floorsDrawn(floors, [shown], { level, state: state({ flags }) }).map(f => f.id);

    it('keeps the floor that is shown, since the player has seen it', () => {
        expect(ids('left', 'bonus')).toEqual(['main', 'bonus', 'last']);
        expect(
            floorsDrawn(floors, ['main', 'bonus'], { level: 'left', state: state() }).map(
                f => f.id,
            ),
        ).toEqual(['main', 'bonus', 'last']);
        expect(ids('left', 'main')).toEqual(['main', 'last']);
    });

    it('draws no gated floor when the state is not read', () => {
        expect(
            floorsDrawn(floors, ['main'], { level: 'left', state: null }).map(f => f.id),
        ).toEqual(['main', 'last']);
    });
});

/* SPOILERS-40, SPOILERS-42 */
describe('SPOILERS-40: the Map resolves a floor reveal with the missions', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });
    const catalogue = packData({
        missions: [{ id: 'rescue', title: 'Rescue', group: 'main', done: { flag: 'rescued' } }],
    }).catalogue;
    const names = (flags: Record<string, boolean>, withCatalogue: boolean) => {
        const gameState = state({ position: null, flags });
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState,
                        mapConfig: floorsWith({ mission: 'rescue' }),
                        ...(withCatalogue ? { catalogue } : {}),
                    })}
                />,
                scopeAt('left', { state: gameState }),
            ),
        );
        return [...r.container.querySelectorAll('button.fl-btn')].map(b => b.textContent);
    };

    it('lists the floor once the mission is done, and not before', () => {
        expect(names({ rescued: true }, true)).toEqual([
            'Main stage',
            'Secret stage',
            'Last stage',
        ]);
        expect(names({ rescued: false }, true)).toEqual(['Main stage', 'Last stage']);
    });

    it('keeps it back when the Map has no catalogue to resolve the mission with', () => {
        expect(names({ rescued: true }, false)).toEqual(['Main stage', 'Last stage']);
    });
});

describe('SPOILERS-42: every floor left out, no position', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });
    const allGated = () => {
        const [base] = oneLayerMap([]).layers;
        if (!base) throw new Error('no layer');
        return {
            ...oneLayerMap([]),
            layers: [
                { ...base, id: 'a', name: 'Secret A', revealWhen: UNLOCKED },
                { ...base, id: 'b', name: 'Secret B', revealWhen: UNLOCKED },
            ],
        };
    };
    const draw = (flags: Record<string, boolean>, at: Position3D | null) => {
        const gameState = state({ position: at, flags });
        return render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState,
                        mapConfig: allGated(),
                        positionRef: { current: at },
                    })}
                />,
                scopeAt('left', { state: gameState }),
            ),
        );
    };

    it('names no floor: no button, option or text', () => {
        const r = draw({}, null);
        expect(r.container.querySelectorAll('button.fl-btn')).toHaveLength(0);
        expect(r.container.innerHTML).not.toContain('Secret');
    });

    it('names the floors once their reveal holds', () => {
        const r = draw({ unlocked: true }, null);
        expect([...r.container.querySelectorAll('button.fl-btn')].map(b => b.textContent)).toEqual([
            'Secret A',
            'Secret B',
        ]);
    });
});
