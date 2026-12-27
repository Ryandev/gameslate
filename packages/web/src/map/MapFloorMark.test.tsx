import { describe, expect, it } from 'vitest';
import { FloorChangeTags, FloorExitTags } from './MapFloorTags.js';
import type { FloorExit } from '../nav/floorExits.js';
import type { FloorChange } from '../nav/navMap.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { render } from '../testing/render.js';

/* MAP-490: what the round mark of a floor sign shows, for each way a way can go. */

const [layer] = oneLayerMap([]).layers;
const f1 = { ...layer!, id: 'f1', name: '1F' };
const layers = [f1, { ...f1, id: 'f2', name: '2F' }];
const view = {
    layer: f1,
    vbW: 100,
    vbH: 100,
    angles: { yawDeg: 0, pitchDeg: 90 },
    pivotY: 0,
};
const way = { from: 'f1', to: 'f2', at: [10, 0, 10], arrive: [10, 0, 10], needs: null } as const;
const tags = { onShowFloor: () => undefined, lit: null, layers, view };

const exitMark = (direction: FloorExit['direction']): string => {
    const exits: FloorExit[] = [{ ...way, at: [10, 0, 10], arrive: [10, 0, 10], direction }];
    const r = render(<FloorExitTags {...tags} exits={exits} />);
    return r.container.querySelector('.map-floor-mark svg')?.innerHTML ?? 'none';
};

describe('the round mark of a floor sign', () => {
    it('MAP-490: up, down, a drop and a level way each have a picture of their own, and no text', () => {
        const pictures = (['up', 'down', 'drop', 'level'] as const).map(exitMark);
        expect(pictures).not.toContain('none');
        expect(new Set(pictures).size).toBe(4);
    });

    it("MAP-490: a route's sign shows the same steps as the floor's own", () => {
        const change: FloorChange = {
            ...way,
            at: [10, 0, 10],
            arrive: [10, 0, 10],
            direction: 'up',
        };
        const r = render(<FloorChangeTags {...tags} changes={[change]} exits={[]} layer={f1} />);
        const mark = r.container.querySelector('.map-floor-tag .map-floor-mark');
        expect(mark?.querySelector('svg')?.innerHTML).toBe(exitMark('up'));
        expect(mark?.textContent).toBe('');
        expect(mark?.getAttribute('aria-hidden')).toBe('true');
    });
});
