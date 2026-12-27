import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { oneLayerMap, pin } from '../testing/fixtures.js';

/* MAP-500 (#794): a floor with its own `viewBox` is drawn on a canvas of that shape; a floor
 * without one on its place's, as before. */

const at = pin('p1', { label: 'Mark', world: [50, 0, 50] });
const leftOf = (viewBox?: [number, number]) => {
    const map = oneLayerMap([at]);
    const [layer] = map.layers;
    if (!layer) throw new Error('no layer');
    const shaped = { ...map, layers: [viewBox ? { ...layer, viewBox } : layer] };
    const r = render(<MapPanel {...props({ mapConfig: shaped })} />);
    return r.container.querySelector<HTMLElement>('button.map-landmark')?.style.left;
};

describe('MAP-500: the shape of a floor', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it("a floor without a viewBox is drawn on its place's, as before", () => {
        expect(leftOf()).toBe('50%');
    });
    it('a floor with a wider one lays its pins out on that canvas', () => {
        expect(leftOf([200, 100])).toBe('25%');
    });

    it('switching from an own floor to a wide one and back re-lays the pins on each canvas', () => {
        const map = oneLayerMap([at]);
        const [base] = map.layers;
        if (!base) throw new Error('no layer');
        const wide = {
            ...base,
            id: 'wide',
            name: 'Wide',
            viewBox: [200, 100] as [number, number],
            landmarks: [pin('w1', { label: 'Far', world: [50, 0, 50] })],
        };
        const r = render(<MapPanel {...props({ mapConfig: { ...map, layers: [base, wide] } })} />);
        const lefts = () =>
            [...r.container.querySelectorAll<HTMLElement>('button.map-landmark')].map(
                b => b.style.left,
            );
        const tab = (i: number) =>
            r.click([...r.container.querySelectorAll<HTMLElement>('button.fl-btn')].at(i));
        expect(lefts()).toContain('50%');
        tab(-1);
        expect(lefts()).toEqual(['25%']);
        expect(r.container.querySelector('.fl-btn.active')?.textContent).toContain('Wide');
        tab(0);
        expect(lefts()).toEqual(['50%']);
        expect(r.container.querySelector('.fl-btn.active')?.textContent).not.toContain('Wide');
    });
});
