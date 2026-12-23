// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
    findContainingOrNearestPolygon,
    parseVectorFloorplan,
    pointInPolygon,
} from './floorplan.js';

const svg = (body: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${body}</svg>`;

describe('parseVectorFloorplan', () => {
    it("MAP-19: keeps each shape's cell, its own or its group's, and drops a cell id that isn't one", () => {
        const parsed = parseVectorFloorplan(
            svg(
                '<g data-cell="r1"><path d="M0 0L1 1"/><path data-cell="r2" d="M2 2L3 3"/></g>' +
                    '<path data-cell="a b" d="M4 4L5 5"/><path d="M6 6L7 7"/>',
            ),
        );
        expect(parsed?.shapes.map(s => s.cell)).toEqual(['r1', 'r2', undefined, undefined]);
    });

    it('MAP-71: tells the ground and walls groups from the rest, and reads the reach', () => {
        const parsed = parseVectorFloorplan(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" data-heights-reach="900">` +
                '<g fill="#0a192f"><path d="M0 0L1 1"/></g>' +
                '<g data-ground=""><g fill="#112233"><path data-cell="r1" d="M2 2L3 3"/></g></g>' +
                '<g data-walls=""><path d="M4 4L5 5"/></g></svg>',
        );
        expect(parsed?.heightsReach).toBe(900);
        expect(parsed?.shapes.map(s => s.role)).toEqual([undefined, 'ground', 'walls']);
        /* a group nested in the ground group keeps the cell and the paint */
        expect(parsed?.shapes[1]?.cell).toBe('r1');
        expect(parsed?.shapes[1]?.paint.fill).toBe('#112233');
    });

    it.each(['0', '-3', 'NaN', 'Infinity', '9e999', '1000000001', 'abc', ''])(
        'MAP-77: takes a reach of %j as no heights',
        reach => {
            const parsed = parseVectorFloorplan(
                `<svg xmlns="http://www.w3.org/2000/svg" data-heights-reach="${reach}"><path d="M0 0L1 1"/></svg>`,
            );
            expect(parsed?.heightsReach).toBeUndefined();
        },
    );

    it('MAP-72: a plan with none of it has no reach and no roles', () => {
        const parsed = parseVectorFloorplan(svg('<path d="M0 0L1 1"/>'));
        expect(parsed?.heightsReach).toBeUndefined();
        expect(parsed?.shapes[0]?.role).toBeUndefined();
    });

    it.each([
        ['a script', '<script>alert(1)</script>'],
        ['an event handler', '<rect onclick="x()" width="1" height="1"/>'],
        ['foreignObject', '<foreignObject><div/></foreignObject>'],
        ['a javascript: URL', '<a href="javascript:x"/>'],
    ])('refuses an SVG with %s', (_name, body) => {
        expect(parseVectorFloorplan(svg(body))).toBeNull();
    });

    it('keeps plain shapes, re-inks colours and never scales strokes', () => {
        const parsed = parseVectorFloorplan(
            svg(
                '<g stroke="#38bdf8" stroke-width="1.5"><rect x="1" y="2" width="3" height="4" fill="#13263e"/></g>',
            ),
        );
        expect(parsed?.shapes).toEqual([
            {
                kind: 'rect',
                attrs: {
                    strokeWidth: '1.65',
                    vectorEffect: 'non-scaling-stroke',
                    x: '1',
                    y: '2',
                    width: '3',
                    height: '4',
                },
                paint: { fill: 'var(--plan-room)', stroke: 'var(--plan-line)' },
            },
        ]);
    });

    it('passes an ink it has no variable for through unchanged', () => {
        const parsed = parseVectorFloorplan(svg('<rect width="1" height="1" fill="#abcdef"/>'));
        expect(parsed?.shapes[0]?.paint).toEqual({ fill: '#abcdef' });
    });

    it('drops text and shapes whose geometry is missing or not plain numbers', () => {
        const parsed = parseVectorFloorplan(
            svg(
                '<text>Hi</text><line x1="0" y1="0" x2="1"/><path d="M0 0 L url(#x)"/><circle cx="1" cy="1" r="2"/>',
            ),
        );
        expect(parsed?.shapes.map(s => s.kind)).toEqual(['circle']);
    });

    it('reads the active room polygons', () => {
        const parsed = parseVectorFloorplan(
            svg('<g fill="#13263e"><polygon points="0,0 10,0 10,10"/></g>'),
        );
        expect(parsed?.activePolys).toEqual([
            {
                pointsAttr: '0,0 10,0 10,10',
                pts: [
                    [0, 0],
                    [10, 0],
                    [10, 10],
                ],
            },
        ]);
    });
});

describe('room polygons', () => {
    const square = {
        pointsAttr: '',
        pts: [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10],
        ] as Array<[number, number]>,
    };
    it('point in polygon', () => {
        expect(pointInPolygon(5, 5, square.pts)).toBe(true);
        expect(pointInPolygon(15, 5, square.pts)).toBe(false);
    });
    it('a tap outside every room picks the nearest within 85 units, else none', () => {
        expect(findContainingOrNearestPolygon(50, 5, [square])).toBe(square);
        expect(findContainingOrNearestPolygon(200, 200, [square])).toBeNull();
    });
});
