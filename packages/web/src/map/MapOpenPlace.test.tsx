import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { spotCardExtras } from './OpenMapButton.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-499 (#794): a pin that opens a place has one "Open map" button on its card, which shows that
 * place as a visited place (MAP-310); none for a pin the level holds back or a place with no map. */

const gate = pin('temple_pin', {
    label: 'Water Temple',
    world: [30, 0, 30],
    opensPlace: 'temple',
} as never);
const ruins = pin('ruins_pin', {
    label: 'Old Ruins',
    world: [60, 0, 60],
    opensPlace: 'ruins',
} as never);
const held = pin('held_pin', {
    label: 'Secret Grotto',
    world: [80, 0, 20],
    opensPlace: 'temple',
    revealWhen: { flag: 'seen' },
} as never);
const here = state({ position: null, flags: { seen: false } });

describe('MAP-499: the card of a pin that opens a place', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    function open(
        pinLabel: string,
        level: 'all' | 'left' | 'found' = 'all',
        visited: string[] = ['temple'],
        nextGoal: { locationId: string; pinId: string } | null = null,
    ) {
        const opened: string[] = [];
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        locationId: 'meadow',
                        gameState: here,
                        mapConfig: oneLayerMap([gate, ruins, held]),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                        getSpotHint: lm =>
                            lm ? { title: lm.label, tier1: '', landmark: lm } : null,
                        openPlace: { hasMap: id => id === 'temple', open: id => opened.push(id) },
                    })}
                />,
                scopeAt(level, { state: here, visited, here: 'meadow', nextGoal }),
            ),
        );
        const pins = [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')];
        /* a pin held back is "?", so none is found by name: every pin is tapped in turn */
        const named = pins.find(b => b.textContent?.includes(pinLabel));
        const openButtons: HTMLElement[] = [];
        for (const pin of named ? [named] : pins) {
            r.click(pin);
            openButtons.push(
                ...[...r.container.querySelectorAll<HTMLElement>('button')].filter(
                    b => b.textContent === 'Open map',
                ),
            );
        }
        return { r, opened, openButtons };
    }

    it('has one "Open map" button that opens the place and no route', () => {
        const { r, opened, openButtons } = open('Water Temple');
        expect(openButtons).toHaveLength(1);
        r.click(openButtons[0]);
        expect(opened).toEqual(['temple']);
    });

    it.each(['found', 'left'] as const)(
        'MAP-499: at "%s" a place not yet reached has none, a visited one has one',
        level => {
            expect(open('Water Temple', level, []).openButtons).toHaveLength(0);
            expect(open('Water Temple', level, ['temple']).openButtons).toHaveLength(1);
        },
    );

    it('MAP-499: at "Everything" a place not yet reached has the button, as a visited one does', () => {
        expect(open('Water Temple', 'all', []).openButtons).toHaveLength(1);
        expect(open('Water Temple', 'all', ['temple']).openButtons).toHaveLength(1);
    });

    it('MAP-499: at "left" a place not yet reached that is also Next\'s is marked Next, with no button', () => {
        const { r, openButtons } = open('Water Temple', 'left', [], {
            locationId: 'temple',
            pinId: 'x',
        });
        expect(r.container.querySelector('.map-landmark.is-next-pin')).not.toBeNull();
        expect(openButtons).toHaveLength(0);
    });

    it('has none where the plugin has no map for the place', () => {
        expect(open('Old Ruins').openButtons).toHaveLength(0);
    });

    it('has none for a pin the level holds back, which stays "?"', () => {
        const { r, openButtons } = open('?', 'left');
        expect(openButtons).toHaveLength(0);
        expect(r.container.textContent).not.toContain('Secret Grotto');
    });

    it('has none where the app gives no way to open a place', () => {
        const r = render(
            <MapPanel
                {...props({
                    mapConfig: oneLayerMap([gate]),
                    mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                    getSpotHint: lm => (lm ? { title: lm.label, tier1: '', landmark: lm } : null),
                })}
            />,
        );
        r.click(r.container.querySelector<HTMLElement>('button.map-landmark') ?? undefined);
        expect(r.container.textContent).not.toContain('Open map');
    });
});

describe('MAP-499: "Open map" is offered only for a pin the level names', () => {
    const card = { payload: { landmark: gate } } as never;
    const p = {
        nextPinId: null,
        nextStepTitle: null,
        locationId: 'hyrule',
        openPlace: { hasMap: () => true, open: () => undefined },
    };
    const named = (view: 'shown' | 'masked', spotlit = false) =>
        ({
            viewOf: () => view,
            placeMarks: { openable: () => true },
            named: () => (view === 'shown' || spotlit ? gate : undefined),
        }) as never;
    it('names the place for a named pin, none for a held-back one', () => {
        expect(spotCardExtras(p, card, named('shown')).opensPlace).toBe('temple');
        expect(spotCardExtras(p, card, named('masked')).opensPlace).toBeNull();
    });
    it('none for a held-back pin a route or nudge spotlit, whose name `named` still gives', () => {
        expect(spotCardExtras(p, card, named('masked', true)).opensPlace).toBeNull();
    });
});

describe('MAP-499: a held-back pin is not opened through a spotlight or Next', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());
    const nextGoal = { locationId: 'temple', pinId: 'x' };
    it.each([
        ['spotlit by a route', { spotlight: { target: { landmarkId: 'held_pin' }, seq: 1 } }],
        ["the pin of Next's place", {}],
    ])('%s: the card has no "Open map" and names nothing', (_n, extra) => {
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: here,
                        mapConfig: oneLayerMap([held]),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                        getSpotHint: lm =>
                            lm ? { title: lm.label, tier1: '', landmark: lm } : null,
                        openPlace: { hasMap: () => true, open: () => undefined },
                        ...extra,
                    })}
                />,
                scopeAt('left', { state: here, nextGoal }),
            ),
        );
        r.click(r.container.querySelector<HTMLElement>('button.map-landmark') ?? undefined);
        expect(r.container.textContent).not.toContain('Open map');
        expect(r.container.textContent).not.toContain('Secret Grotto');
    });
});
