import { describe, expect, it } from 'vitest';
import { FloorChangeTags, FloorExitTags } from './MapFloorTags.js';
import type { FloorExit } from '../nav/floorExits.js';
import type { FloorChange } from '../nav/navMap.js';
import { oneLayerMap } from '../testing/fixtures.js';
import { render } from '../testing/render.js';

/* MAP-524: what the round mark of a floor sign shows, for each way a way can go. */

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
    it('MAP-524: up, down, a drop and a level way each have a picture of their own, and no text', () => {
        const pictures = (['up', 'down', 'drop', 'level'] as const).map(exitMark);
        expect(pictures).not.toContain('none');
        expect(new Set(pictures).size).toBe(4);
    });

    /* the shaft of each arrow, from its tail to its tip: up the screen, and down it */
    it.each([
        ['up', 'M6 11V3'],
        ['down', 'M18 2.5v8'],
    ] as const)('MAP-524: the steps going %s have the arrow going the same way', (way, shaft) => {
        expect(exitMark(way)).toContain(shaft);
    });

    it.each([
        ['up', 'up', 'down'],
        ['down', 'down', 'up'],
        ['level', 'level', 'level'],
        ['drop', 'drop', 'drop'],
    ] as const)(
        'MAP-524: a route going %s leaves by the mark for %s and lands at the one for %s',
        (direction, leaves, lands) => {
            const change: FloorChange = {
                ...way,
                at: [10, 0, 10],
                arrive: [10, 0, 10],
                direction,
            };
            const markOn = (layer: typeof f1) => {
                const r = render(
                    <FloorChangeTags {...tags} changes={[change]} exits={[]} layer={layer} />,
                );
                return r.container.querySelector('.map-floor-tag .map-floor-mark');
            };
            const leaving = markOn(f1);
            expect(leaving?.querySelector('svg')?.innerHTML).toBe(exitMark(leaves));
            expect(leaving?.textContent).toBe('');
            expect(leaving?.getAttribute('aria-hidden')).toBe('true');
            const landing = markOn({ ...f1, id: 'f2', name: '2F' });
            expect(landing?.querySelector('svg')?.innerHTML).toBe(exitMark(lands));
        },
    );
});
