import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextGoal } from '@mabelguide/sdk';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-502, MAP-504 (#794): on a world picture of pins that open places, Next's mark is on the pin
 * of the place that holds Next's step (or one it stands for), where that place is reached or the
 * level allows it; the player's own place is "you are here" on its pin. */

const pins = [
    pin('meadow', {
        label: 'Sacred Meadow',
        world: [20, 0, 20],
        opensPlace: 'meadow',
        standsFor: ['forest_temple'],
    } as never),
    pin('mountain', {
        label: 'Death Mountain',
        world: [70, 0, 70],
        opensPlace: 'mountain',
    } as never),
];
const world = state({ position: null, locationId: 'forest_temple' });
const NEXT = (locationId: string): NextGoal => ({ locationId, pinId: 'x' });

describe('MAP-502, MAP-504: Next and the player on the world picture', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    function draw(
        next: NextGoal | null,
        over: {
            level?: 'all' | 'left' | 'found';
            visited?: string[];
            here?: string;
            pins?: typeof pins;
        } = {},
    ) {
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'world',
                        gameState: world,
                        mapConfig: oneLayerMap(over.pins ?? pins),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                    })}
                />,
                scopeAt(over.level ?? 'all', {
                    state: world,
                    nextGoal: next,
                    visited: over.visited ?? [],
                    here: over.here ?? 'forest_temple',
                }),
            ),
        );
        const text = (sel: string) =>
            [...r.container.querySelectorAll(sel)].map(e => e.textContent ?? '');
        return {
            next: text('.map-landmark.is-next-pin'),
            hereMark: [...r.container.querySelectorAll('.map-landmark.is-here-pin')].map(
                e => e.getAttribute('aria-label') ?? e.textContent ?? '',
            ),
        };
    }

    it('marks the pin of the place that holds Next, and one that stands for it', () => {
        expect(draw(NEXT('mountain'), { visited: ['mountain'] }).next.join()).toContain(
            'Death Mountain',
        );
        expect(draw(NEXT('forest_temple'), { visited: ['meadow'] }).next.join()).toContain(
            'Sacred Meadow',
        );
    });
    it('marks nothing where Next shows nothing, or another place', () => {
        expect(draw(null).next).toEqual([]);
        expect(draw(NEXT('elsewhere')).next).toEqual([]);
    });
    it('marks an unreached place only where the level allows it', () => {
        expect(draw(NEXT('mountain'), { level: 'left' }).next.join()).toContain('Death Mountain');
        expect(draw(NEXT('mountain'), { level: 'found' }).next).toEqual([]);
        expect(draw(NEXT('mountain'), { level: 'found', visited: ['mountain'] }).next).toHaveLength(
            1,
        );
    });
    it('MAP-505: at "found" a reached pin does not mark Next in a place not yet reached', () => {
        const at = { level: 'found', here: 'meadow' } as const;
        expect(draw(NEXT('forest_temple'), { ...at, visited: ['meadow'] }).next).toEqual([]);
        const both = { ...at, visited: ['meadow', 'forest_temple'] };
        expect(draw(NEXT('forest_temple'), both).next).toHaveLength(1);
    });
    it('puts "you are here" on the pin that stands for the player\'s place', () => {
        const mark = draw(null).hereMark;
        expect(mark).toHaveLength(1);
        expect(mark.join()).toContain('Sacred Meadow');
        expect(draw(null, { here: 'mountain' }).hereMark.join()).toContain('Death Mountain');
        expect(draw(null, { here: 'nowhere' }).hereMark).toEqual([]);
    });

    describe('MAP-636: a way out is "you are here" only as the floor\'s one way there', () => {
        const way = (id: string, at: number, leads: object) =>
            pin(id, { kind: 'exit', label: id, world: [at, 0, at], ...leads } as never);
        const here = (...floor: typeof pins) =>
            draw(null, { here: 'choras', visited: ['choras'], pins: floor }).hereMark;
        const bridge = way('Bridge', 20, { opensPlace: 'choras' });
        const other = way('Cave', 50, { opensPlace: 'cave' });

        it('the one way there is marked, beside one to another place', () => {
            expect(here(bridge, other)).toEqual(['Bridge, you are here']);
        });
        it.each([
            ['by the place it is in', { area: 'choras' }],
            ['by the place it opens', { opensPlace: 'choras' }],
            ['kept back by the story', { area: 'choras', revealWhen: { flag: 'later' } }],
        ])('none is while another leads there, %s', (_, leads) => {
            expect(here(bridge, way('Cafe', 70, leads), other)).toEqual([]);
        });
        it('a pin that is no way out still is', () => {
            const town = pin('town', {
                label: 'Town',
                world: [20, 0, 20],
                opensPlace: 'choras',
            } as never);
            expect(here(town, way('Cafe', 70, { area: 'choras' }))).toEqual(['Town, you are here']);
        });
    });

    it('a pin that is Next and here keeps both in its name: "Next: X, you are here"', () => {
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'world',
                        gameState: world,
                        mapConfig: oneLayerMap(pins),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                    })}
                />,
                scopeAt('all', {
                    state: world,
                    nextGoal: NEXT('forest_temple'),
                    here: 'forest_temple',
                }),
            ),
        );
        const mark = r.container.querySelector('.map-landmark.is-here-pin.is-next-pin');
        expect(mark?.getAttribute('aria-label')).toBe('Next: Sacred Meadow, you are here');
    });
});

describe('MAP-510: a pin that opens a place is never folded into a count', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    const crowd = (opens: boolean) =>
        [1, 2, 3].map(i =>
            pin(`p${i}`, {
                label: `Place ${i}`,
                world: [50 + i, 0, 50],
                ...(opens ? { opensPlace: `place${i}` } : {}),
            } as never),
        );
    const draw = (opens: boolean, level: 'all' | 'left' = 'all') =>
        render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'world',
                        gameState: world,
                        mapConfig: oneLayerMap(crowd(opens)),
                    })}
                />,
                scopeAt(level, { state: world, here: 'forest_temple' }),
            ),
        ).container;

    it('folds three close pins, but draws each one that opens a place', () => {
        expect(draw(false).querySelector('.map-cluster')?.textContent).toBe('3');
        const container = draw(true);
        expect(container.querySelector('.map-cluster')).toBeNull();
        expect(container.querySelectorAll('button.map-landmark')).toHaveLength(3);
    });

    it('draws each one the level holds back as "?" too, at "Where to go next"', () => {
        const container = draw(true, 'left');
        expect(container.querySelector('.map-cluster')).toBeNull();
        expect(container.querySelectorAll('button.map-landmark')).toHaveLength(3);
    });
});

describe('MAP-511: the pin of a place not reached goes by the level, with no area set', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    const doors = [
        pin('door', {
            label: 'Death Mountain',
            world: [70, 0, 70],
            opensPlace: 'mountain',
        } as never),
    ];
    const text = (
        level: 'all' | 'left' | 'found',
        visited: string[] = [],
        nextGoal: NextGoal | null = null,
    ) =>
        render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'world',
                        gameState: world,
                        mapConfig: oneLayerMap(doors),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                    })}
                />,
                scopeAt(level, { state: world, visited, here: 'forest_temple', nextGoal }),
            ),
        ).container.textContent ?? '';

    it('is not named below Everything until the place is reached', () => {
        expect(text('found')).not.toContain('Death Mountain');
        expect(text('left')).not.toContain('Death Mountain');
        expect(text('all')).toContain('Death Mountain');
        expect(text('found', ['mountain'])).toContain('Death Mountain');
    });

    it('is named at "Where to go next" while Next marks it, and not at "Only what I\'ve found"', () => {
        expect(text('left', [], NEXT('mountain'))).toContain('Death Mountain');
        expect(text('found', [], NEXT('mountain'))).not.toContain('Death Mountain');
    });
});
