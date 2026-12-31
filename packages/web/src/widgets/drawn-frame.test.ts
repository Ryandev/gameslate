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
        expect(frameOf([room(100, 200, 300, 100), room(300, 300, 200, 100)], [1000, 950])).toEqual({
            x: 76,
            y: 176,
            w: 448,
            h: 248,
        });
    });

    it('MISSIONS-75: one small room is shown in its middle, no more than four times enlarged', () => {
        expect(frameOf([room(800, 100, 20, 20)], [1000, 800])).toEqual({
            x: 685,
            y: 10,
            w: 250,
            h: 200,
        });
    });

    it('MISSIONS-75: with nothing it can measure, the whole floor', () => {
        const all = { x: 0, y: 0, w: 1000, h: 950 };
        expect(frameOf([], [1000, 950])).toEqual(all);
        const curve: VectorShape = { kind: 'path', attrs: { d: 'M0 0 Q 1 1 2 2' }, paint: {} };
        expect(frameOf([room(0, 0, 9, 9), curve], [1000, 950])).toEqual(all);
    });
});
