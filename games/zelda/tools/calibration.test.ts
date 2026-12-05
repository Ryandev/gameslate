import { describe, expect, it } from 'vitest';
import { pyFloat, pyStr } from '../../shared/tools/py.js';
import { computeAffine, inBounds, toUv } from './affine.js';
import { bestTriple, calibrationLandmarks, pickCalibrationTriple } from './calibration.js';
import type { CalibrationPoint } from './calibration.js';
import type { RoomGeom } from './inputs.js';

const IDENTITY_ISH = computeAffine({ xMin: -100, xMax: 100, zMin: -50, zMax: 50 });

describe('computeAffine', () => {
    it('fits the wider axis into the 840×790 drawing area, centred', () => {
        expect(IDENTITY_ISH.matrix.map(pyStr)).toEqual([
            '4.2',
            '0.0',
            '500.0',
            '0.0',
            '4.2',
            '495.0',
        ]);
    });

    it('clamps tiny spans to 40 world units', () => {
        const a = computeAffine({ xMin: 0, xMax: 10, zMin: 0, zMax: 10 });
        expect([a.scale, a.tx, a.ty]).toEqual([19.75, 401.25, 396.25]);
    });

    it('rounds projected points to one decimal as Python floats', () => {
        expect(toUv(IDENTITY_ISH, 1, 1).map(pyStr)).toEqual(['504.2', '499.2']);
    });

    it('keeps points strictly inside the margin', () => {
        expect(inBounds(IDENTITY_ISH, 0, 0)).toBe(true);
        expect(inBounds(IDENTITY_ISH, (972 - 500) / 4.2, 0)).toBe(false);
    });
});

const pt = (x: number, z: number, label = `${x},${z}`): CalibrationPoint => ({ x, y: 0, z, label });

describe('bestTriple', () => {
    it('needs three candidates', () => {
        expect(bestTriple(IDENTITY_ISH, [pt(0, 0), pt(1, 1)])).toBeUndefined();
    });

    it('takes the x extremes and the point making the largest triangle', () => {
        const found = bestTriple(IDENTITY_ISH, [
            pt(0, 0),
            pt(-50, 0),
            pt(50, 0),
            pt(0, 40),
            pt(0, -10),
        ]);
        expect(found?.triple.map(p => p.label)).toEqual(['-50,0', '50,0', '0,40']);
    });

    it('breaks ties by keeping the first candidate, like Python min/max', () => {
        const found = bestTriple(IDENTITY_ISH, [
            pt(-50, 0, 'a'),
            pt(-50, 5, 'b'),
            pt(50, 0, 'c'),
            pt(50, 5, 'd'),
            pt(0, 20, 'e'),
            pt(0, -20, 'f'),
        ]);
        expect(found?.triple.map(p => p.label)).toEqual(['a', 'c', 'e']);
    });

    it('switches to z extremes when x barely spreads on screen', () => {
        const found = bestTriple(IDENTITY_ISH, [pt(0, -40), pt(1, 40), pt(2, 0)]);
        expect(found?.triple.map(p => p.label)).toEqual(['0,-40', '1,40', '2,0']);
    });
});

describe('pickCalibrationTriple', () => {
    const room = (cx: number, cz: number): RoomGeom => ({
        loops: [],
        med_y: 10,
        min_y: 0,
        max_y: 20,
        cx: pyFloat(cx),
        cz: pyFloat(cz),
    });

    it('falls back to a fixed on-screen triangle when no room spreads far enough', () => {
        const triple = pickCalibrationTriple({
            affine: IDENTITY_ISH,
            layerRooms: [0],
            rooms: [[0, room(0, 0)]],
            refY: 10,
        });
        const landmarks = calibrationLandmarks(triple);
        expect(landmarks.map(l => l.label)).toEqual(['Sector A', 'Sector B', 'Sector C']);
        /* An int reference height stays an int, as round(int, 1) does in Python. */
        expect(landmarks[0]?.world.map(pyStr)).toEqual(['-35.7', '10', '-34.5']);
    });

    it('uses room centres when they span a big enough triangle', () => {
        const triple = pickCalibrationTriple({
            affine: IDENTITY_ISH,
            layerRooms: [0, 1, 2],
            rooms: [
                [0, room(-50, 0)],
                [1, room(50, 0)],
                [2, room(0, 40)],
            ],
            refY: 10,
        });
        expect(triple.map(p => p.label)).toEqual(['Room 0', 'Room 1', 'Room 2']);
    });
});
