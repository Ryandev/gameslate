// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseVectorFloorplan } from '../map/floorplan.js';
import { findCellAt } from './cell-at.js';

/* SPOILERS-85: the cell a drawing holds at a pin's point */

const plan = (body: string) => {
    const parsed = parseVectorFloorplan(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`,
    );
    if (!parsed) throw new Error('the test drawing did not parse');
    return parsed;
};

const all = () => true;

describe('SPOILERS-85: findCellAt', () => {
    it('SPOILERS-85: reads a rect, a circle and a polygon', () => {
        const p = plan(
            '<rect data-cell="r" x="0" y="0" width="10" height="10"/>' +
                '<circle data-cell="c" cx="50" cy="50" r="5"/>' +
                '<polygon data-cell="p" points="80,80 95,80 95,95 80,95"/>',
        );
        expect(findCellAt(p, 5, 5, all)).toBe('r');
        expect(findCellAt(p, 52, 50, all)).toBe('c');
        expect(findCellAt(p, 90, 90, all)).toBe('p');
        expect(findCellAt(p, 30, 30, all)).toBeUndefined();
    });

    it('SPOILERS-85: reads a path of straight lines, absolute or relative', () => {
        const p = plan(
            '<path data-cell="a" d="M0 0 L20 0 L20 20 L0 20 Z"/>' +
                '<path data-cell="b" d="m40 40 h20 v20 h-20 z"/>',
        );
        expect(findCellAt(p, 10, 10, all)).toBe('a');
        expect(findCellAt(p, 50, 50, all)).toBe('b');
        expect(findCellAt(p, 30, 30, all)).toBeUndefined();
    });

    it('SPOILERS-85: a room drawn as separate loops is found in each of them', () => {
        const p = plan(
            '<path data-cell="a" d="M0 0H20V20H0Z M60 0H80V20H60Z M30 60H50V80H30Z"/>' +
                '<path data-cell="b" d="M30 0H50V20H30Z"/>',
        );
        for (const [u, v] of [
            [10, 10],
            [70, 10],
            [40, 70],
        ] as const)
            expect(findCellAt(p, u, v, all)).toBe('a');
        expect(findCellAt(p, 40, 10, all)).toBe('b');
        expect(findCellAt(p, 40, 40, all)).toBeUndefined();
    });

    it('SPOILERS-85: a path with a curve names no cell, and a line holds none', () => {
        const p = plan(
            '<path data-cell="a" d="M0 0 C 10 0 20 10 20 20 L0 20 Z"/>' +
                '<line data-cell="l" x1="40" y1="40" x2="60" y2="60"/>',
        );
        expect(findCellAt(p, 5, 15, all)).toBeUndefined();
        expect(findCellAt(p, 50, 50, all)).toBeUndefined();
    });

    it('SPOILERS-85: a shape naming no cell names none', () => {
        expect(
            findCellAt(plan('<rect x="0" y="0" width="50" height="50"/>'), 5, 5, all),
        ).toBeUndefined();
    });

    it('SPOILERS-85: a cell the layer does not name is never found, an area under an unnamed id included', () => {
        const p = plan(
            '<g data-cell-areas="1"><rect data-cell="sq-9" x="0" y="0" width="50" height="50"/></g>' +
                '<rect data-cell="room" x="0" y="0" width="50" height="50"/>',
        );
        expect(findCellAt(p, 10, 10, c => c === 'room')).toBe('room');
        expect(findCellAt(p, 10, 10, c => c === 'other')).toBeUndefined();
    });
});
