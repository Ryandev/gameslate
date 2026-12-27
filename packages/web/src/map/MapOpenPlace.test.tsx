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

    function open(pinLabel: string, level: 'all' | 'left' = 'all') {
        const opened: string[] = [];
        const r = render(
            underSpoilers(
                <MapPanel
                    {...props({
                        gameState: here,
                        mapConfig: oneLayerMap([gate, ruins, held]),
                        mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                        getSpotHint: lm =>
                            lm ? { title: lm.label, tier1: '', landmark: lm } : null,
                        openPlace: { hasMap: id => id === 'temple', open: id => opened.push(id) },
                    })}
                />,
                scopeAt(level, { state: here }),
            ),
        );
        const button = [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')].find(
            b => b.textContent?.includes(pinLabel),
        );
        r.click(button);
        const buttons = [...r.container.querySelectorAll<HTMLElement>('button')];
        return { r, opened, openButtons: buttons.filter(b => b.textContent === 'Open map') };
    }

    it('has one "Open map" button that opens the place and no route', () => {
        const { r, opened, openButtons } = open('Water Temple');
        expect(openButtons).toHaveLength(1);
        r.click(openButtons[0]);
        expect(opened).toEqual(['temple']);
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
    const named = (shown: boolean) => ({ named: () => (shown ? gate : undefined) }) as never;
    it('names the place for a named pin, none for a held-back one', () => {
        expect(spotCardExtras(p, card, named(true)).opensPlace).toBe('temple');
        expect(spotCardExtras(p, card, named(false)).opensPlace).toBeNull();
    });
});
