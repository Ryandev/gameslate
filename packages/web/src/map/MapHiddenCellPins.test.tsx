import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SpoilerLevel } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import type { MapPanelProps } from './map-types.js';
import { makePinKey } from '../ai/llm.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-99: a pin the pack put in a cell the level leaves out is left out with it. */

function drawnPins(
    level: SpoilerLevel,
    flags: Record<string, boolean>,
    over: Partial<MapPanelProps> = {},
) {
    const gameState = state({ position: null, flags });
    const map = oneLayerMap([
        pin('room_a_enemy', { kind: 'enemy', cell: 'a' }),
        pin('room_b_enemy', { kind: 'enemy', cell: 'b' }),
        pin('loose_enemy', { kind: 'enemy' }),
    ]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    const withCells = {
        ...map,
        layers: [{ ...layer, exploredWhen: { a: { flag: 'a' }, b: { flag: 'b' } } }],
    };
    const r = render(
        underSpoilers(
            <MapPanel
                {...props({
                    gameState,
                    mapConfig: withCells,
                    mapOptions: { ...props().mapOptions, showEnemies: true, groupPinsBelowZoom: 0 },
                    ...over,
                })}
            />,
            scopeAt(level, { state: gameState }),
        ),
    );
    return [...r.container.querySelectorAll('button[title]')].map(
        b => b.getAttribute('title') ?? '',
    );
}

describe('MAP-99: the Map draws a pin by its cell', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('at "Only what I\'ve found" leaves out the pin of a cell not explored', () => {
        const titles = drawnPins('found', { a: true, b: false });
        expect(titles.some(t => t.includes('room a enemy'))).toBe(true);
        expect(titles.some(t => t.includes('room b enemy'))).toBe(false);
        expect(titles.some(t => t.includes('loose enemy'))).toBe(true);
    });

    /* SPOILERS-60: the route still goes there, so the pin is drawn, as a "?" with no name */
    it('still draws a pin the player routed to, in a cell not explored, as a "?"', () => {
        const without = drawnPins('found', { a: true, b: false });
        const titles = drawnPins(
            'found',
            { a: true, b: false },
            { spotlight: { target: { landmarkId: 'room_b_enemy', label: 'Foe' }, seq: 1 } },
        );
        expect(titles.some(t => t.includes('room b enemy'))).toBe(false);
        const unnamed = (all: string[]) => all.filter(t => t.endsWith(': ?') || t.startsWith('?'));
        expect(unnamed(titles).length).toBe(unnamed(without).length + 1);
    });

    it('still draws a pin the player ticked by hand, in a cell not explored', () => {
        const titles = drawnPins(
            'found',
            { a: true, b: false },
            { manualDoneForGame: new Set([makePinKey('temple', 'room_b_enemy')]) },
        );
        expect(titles.some(t => t.includes('room b enemy'))).toBe(true);
    });

    it.each<SpoilerLevel>(['left', 'all'])('at level %s draws every pin', level => {
        const titles = drawnPins(level, { a: true, b: false });
        expect(titles.some(t => t.includes('room b enemy'))).toBe(true);
    });
});
