import { afterEach, describe, expect, it, vi } from 'vitest';
import { MapViewedTabs } from './MapViewedTabs.js';
import { render } from '../testing/render.js';
import { stubFloorWidths } from '../testing/floorWidths.js';

const viewed = {
    tabs: [
        { id: 'a', label: '1F' },
        { id: 'b', label: '1F' },
        { id: 'c', label: 'B1' },
    ],
    onPick: () => undefined,
};

describe('MapViewedTabs measuring (MAP-489)', () => {
    afterEach(() => vi.restoreAllMocks());

    it('MAP-489: the unseen row measured holds every tab and the place, each sized as a tab is', () => {
        const r = render(<MapViewedTabs title="Zora Cape" viewed={viewed} />);
        const measured = [...r.container.querySelectorAll('.floor-measure .fl-btn')];
        const shown = [...r.container.querySelectorAll('[role=tab]')];
        expect(measured.map(el => el.textContent)).toEqual(shown.map(el => el.textContent));
        expect(measured.every(el => el.classList.contains('tab-size'))).toBe(true);
    });

    it('MAP-489: a row a pixel wider than its room is the dropdown, one that fits is the tabs', () => {
        stubFloorWidths({ rowPx: 301, roomPx: 300 });
        const wide = render(<MapViewedTabs title="Zora Cape" viewed={viewed} />);
        expect(wide.container.querySelector('select')).not.toBeNull();
        expect(wide.container.querySelector('[role=tab]')).toBeNull();
        vi.restoreAllMocks();
        stubFloorWidths({ rowPx: 300, roomPx: 300 });
        const fits = render(<MapViewedTabs title="Zora Cape" viewed={viewed} />);
        expect(fits.container.querySelectorAll('[role=tab]')).toHaveLength(4);
    });
});
