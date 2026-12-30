// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { FILL_INK_HEX } from '@mabelguide/sdk';
import { FILL_INKS, parseVectorFloorplan } from './floorplan.js';

/* the sdk copies the web's fill inks (it can't import the web): this fails when they drift */
describe('MAP-453: the sdk’s fill inks are the web’s', () => {
    it('MAP-453: a stroke in each sdk fill ink is in a fill ink here, and the counts match', () => {
        expect(FILL_INKS.size).toBe(FILL_INK_HEX.size);
        for (const hex of FILL_INK_HEX) {
            const plan = parseVectorFloorplan(
                `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0L5 5" stroke="${hex}" fill="none"/></svg>`,
            );
            const stroke = plan?.shapes[0]?.paint.stroke;
            expect(stroke !== undefined && FILL_INKS.has(stroke)).toBe(true);
        }
    });
});
