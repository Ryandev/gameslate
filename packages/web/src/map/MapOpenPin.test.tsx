import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin } from '../testing/fixtures.js';

/* MAP-372: the pin whose card is open is ringed, and only that one. */

function openPinsMap() {
    const map = oneLayerMap([
        pin('chest_a', { label: 'Small Key Chest' }),
        pin('chest_b', { label: 'Small Key Chest' }),
        pin('chest_c', { label: 'Other Chest' }),
    ]);
    return render(
        <MapPanel
            {...props({
                mapConfig: map,
                mapOptions: { ...props().mapOptions, groupPinsBelowZoom: 0 },
                getSpotHint: lm => (lm ? { title: lm.label, tier1: '', landmark: lm } : null),
            })}
        />,
    );
}

const pinButtons = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('button.map-landmark')];
const ringed = (c: HTMLElement) => pinButtons(c).filter(b => b.classList.contains('is-spotlight'));

describe('MAP-372: the open pin is ringed', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('rings no pin before a card is open', () => {
        const r = openPinsMap();
        expect(pinButtons(r.container)).toHaveLength(3);
        expect(ringed(r.container)).toHaveLength(0);
    });

    it('rings only the tapped pin when two share a name, and clears it on close', () => {
        const r = openPinsMap();
        const [first, second] = pinButtons(r.container);
        r.click(second);
        expect(r.container.querySelector('.spot-popover')).not.toBeNull();
        expect(ringed(r.container)).toEqual([second]);
        expect(first?.classList.contains('is-spotlight')).toBe(false);

        r.click(
            r.container.querySelector<HTMLElement>('[aria-label="Close hint card"]') ?? undefined,
        );
        expect(r.container.querySelector('.spot-popover')).toBeNull();
        expect(ringed(r.container)).toHaveLength(0);
    });

    it('moves the ring to another pin when it is tapped', () => {
        const r = openPinsMap();
        const [first, , third] = pinButtons(r.container);
        r.click(first);
        r.click(third);
        expect(ringed(r.container)).toEqual([third]);
    });
});
