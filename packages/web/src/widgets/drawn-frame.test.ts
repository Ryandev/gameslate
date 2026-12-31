import { describe, expect, it } from 'vitest';
import type { VectorShape } from '../map/floorplan.js';
import { frameOf } from './drawn-frame.js';

const room = (x: number, y: number, width: number, height: number): VectorShape => ({
    kind: 'rect',
    attrs: { x: `${x}`, y: `${y}`, width: `${width}`, height: `${height}` },
    paint: {},
});

describe('MISSIONS-75: the part of a floor a whole picture shows', () => {
    it('MISSIONS-75: the box round the rooms, with air on every side', () => {
        expect(frameOf([room(100, 200, 300, 100), room(300, 300, 200, 100)])).toEqual({
            x: 76,
            y: 176,
            w: 448,
            h: 248,
        });
    });

    it('MISSIONS-75: with nothing it can measure, none', () => {
        expect(frameOf([])).toBeNull();
        const curve: VectorShape = { kind: 'path', attrs: { d: 'M0 0 Q 1 1 2 2' }, paint: {} };
        expect(frameOf([room(0, 0, 9, 9), curve])).toBeNull();
    });
});
