import { describe, expect, it } from 'vitest';
import {
    clampPanTo,
    DRAG_PAST_SHARE,
    EDGE_PX,
    fitMap,
    MAX_BAR_SHARE,
    measureBars,
    middleAt,
    settleOut,
    type MeasuredStage,
    type StageGeometry,
} from './mapRoom.js';

/* a phone's stage: the buttons and the place name 100 px deep, the tools 50 px up */
const phone = { stW: 390, stH: 600, headH: 100, barH: 100, toolsH: 50, footH: 50, clearW: 0 };
const geom = (over: Partial<MeasuredStage> = {}, aspect = 1): StageGeometry => {
    const stage = { ...phone, ...over };
    return { ...stage, ...fitMap(stage, aspect) };
};

describe('MAP-583: the whole map opens between the buttons', () => {
    it.each([
        { what: 'a wide map', aspect: 3 },
        { what: 'a square map', aspect: 1 },
        { what: 'a tall map', aspect: 0.3 },
    ])('MAP-583: $what is clear of both bars and of the sides, in the middle', ({ aspect }) => {
        const g = geom({}, aspect);
        const { panX, panY } = middleAt(g, 1);
        const [right, foot] = [g.stW - panX - g.vpW, g.stH - panY - g.vpH];
        expect(panX).toBeGreaterThanOrEqual(EDGE_PX);
        expect(right).toBeCloseTo(panX);
        expect(panY).toBeGreaterThanOrEqual(g.headH + EDGE_PX);
        expect(foot).toBeGreaterThanOrEqual(g.toolsH + EDGE_PX);
        expect(panY - g.headH).toBeCloseTo(foot - g.toolsH);
        expect(g.vpW / g.vpH).toBeCloseTo(aspect);
        /* as large as the room allows: it touches it one way or the other */
        expect(Math.min(panX, panY - g.headH)).toBeCloseTo(EDGE_PX);
    });

    it('MAP-583: a bar deeper than a quarter of the stage takes a quarter, so the map keeps its size', () => {
        const small = geom({ stH: 300, headH: 140, barH: 140 }, 0.5);
        expect(middleAt(small, 1).panY).toBe(300 * MAX_BAR_SHARE + EDGE_PX);
        expect(small.vpH).toBe(300 - 75 - 50 - 2 * EDGE_PX);
    });

    it('MAP-583: a row that comes and goes in a bar does not change where the map opens', () => {
        const more = geom({ barH: 160, footH: 120 });
        expect(more.vpW).toBe(geom().vpW);
        expect(middleAt(more, 1)).toEqual(middleAt(geom(), 1));
    });
});

describe('MAP-583: buttons in the corners of a short screen', () => {
    /* a phone on its side: a 160 px place name on the left, 236 px of buttons on the right */
    const sideways = { stW: 844, stH: 334, headH: 48, barH: 48, toolsH: 48, footH: 48 };
    const clearW = 844 - 2 * (236 + 14);

    it('MAP-583: a tall map takes the whole height between them', () => {
        const g = geom({ ...sideways, clearW }, 0.4);
        expect(g.vpH).toBe(334 - 2 * EDGE_PX);
        expect(middleAt(g, 1)).toEqual({ panX: (844 - g.vpW) / 2, panY: EDGE_PX });
    });

    it('MAP-583: one a little wide for that is as large as stays clear of the buttons sideways', () => {
        const g = geom({ ...sideways, clearW }, 1.15);
        const { panX, panY } = middleAt(g, 1);
        expect(panX).toBeCloseTo((844 - clearW) / 2 + EDGE_PX);
        expect(panY).toBeCloseTo((334 - g.vpH) / 2);
        expect(g.vpH).toBeGreaterThan(geom({ ...sideways, clearW: 0 }, 1.15).vpH);
    });

    it.each([
        { what: 'a wide map', clearW, aspect: 2.6 },
        { what: 'a button across the middle', clearW: 0, aspect: 0.4 },
    ])('MAP-583: $what stays between the bars', ({ clearW, aspect }) => {
        const g = geom({ ...sideways, clearW }, aspect);
        expect(g.vpH).toBeCloseTo(334 - 2 * (48 + EDGE_PX));
        expect(middleAt(g, 1).panY).toBeCloseTo(48 + EDGE_PX);
    });

    it('MAP-583: it is never smaller than between the bars, whatever the shape', () => {
        for (let aspect = 0.2; aspect < 4; aspect += 0.05)
            for (const strip of [0, 100, 300, clearW, 844]) {
                const g = geom({ ...sideways, clearW: strip }, aspect);
                const barsOnly = geom({ ...sideways, clearW: 0 }, aspect);
                expect(g.vpW).toBeGreaterThanOrEqual(barsOnly.vpW);
            }
    });
});

describe('MAP-583: how far a drag takes the map', () => {
    const far = 1e6;
    it.each([1, 1.01, 1.5, 2, 6])(
        'MAP-583: at %fx every edge comes a share of the stage past its room, and no further',
        zoom => {
            const g = geom({}, 0.9);
            const [w, h] = [g.vpW * zoom, g.vpH * zoom];
            const [pastX, pastY] = [g.stW * DRAG_PAST_SHARE, g.stH * DRAG_PAST_SHARE];
            const middle = middleAt(g, zoom);
            const right = clampPanTo(g, zoom, { panX: far, panY: far });
            const left = clampPanTo(g, zoom, { panX: -far, panY: -far });
            /* where an edge meets its room, or the middle for a map smaller than it */
            expect(right.panX).toBeCloseTo(Math.max(EDGE_PX, middle.panX) + pastX);
            expect(right.panY).toBeCloseTo(Math.max(g.headH + EDGE_PX, middle.panY) + pastY);
            expect(left.panX).toBeCloseTo(Math.min(g.stW - EDGE_PX - w, middle.panX) - pastX);
            expect(left.panY).toBeCloseTo(
                Math.min(g.stH - g.toolsH - EDGE_PX - h, middle.panY) - pastY,
            );
        },
    );

    it('MAP-583: a pan within the limits is kept as it is', () => {
        const g = geom();
        const { panX, panY } = middleAt(g, 1);
        expect(clampPanTo(g, 1, { panX: panX + 30, panY: panY - 40 })).toEqual({
            panX: panX + 30,
            panY: panY - 40,
        });
    });

    it.each([1, 2])(
        'MAP-542: at %ix the map comes clear of a whole deep bar, every row of it',
        zoom => {
            const g = geom({ stH: 400, headH: 100, barH: 260, footH: 220 }, 0.5);
            expect(clampPanTo(g, zoom, { panX: 0, panY: far }).panY).toBe(260 + EDGE_PX);
            const foot = clampPanTo(g, zoom, { panX: 0, panY: -far }).panY + g.vpH * zoom;
            expect(foot).toBeCloseTo(400 - 220 - EDGE_PX);
        },
    );
});

describe('MAP-583: zooming out', () => {
    it('MAP-583: a map dragged past its room goes back to the middle evenly, without a jump', () => {
        const g = geom();
        let pan = clampPanTo(g, 1.6, { panX: 1e6, panY: 1e6 });
        const steps: number[] = [];
        for (let i = 60; i > 0; i--) {
            const [from, to] = [1 + i / 100, 1 + (i - 1) / 100];
            /* about the stage's top left corner, which pulls the map there */
            const at = clampPanTo(g, to, {
                panX: (pan.panX * to) / from,
                panY: (pan.panY * to) / from,
            });
            const next = settleOut(g, { from, to }, at);
            steps.push(Math.hypot(next.panX - pan.panX, next.panY - pan.panY));
            pan = next;
        }
        expect(pan.panX).toBeCloseTo(middleAt(g, 1).panX);
        expect(pan.panY).toBeCloseTo(middleAt(g, 1).panY);
        /* px for one hundredth of zoom; let go all at once it would be about 100 */
        expect(Math.max(...steps)).toBeLessThan(10);
    });

    it('MAP-583: zooming in, or out while well zoomed in, moves nothing by itself', () => {
        const g = geom();
        const pan = clampPanTo(g, 3, { panX: 1e6, panY: 1e6 });
        expect(settleOut(g, { from: 1, to: 3 }, pan)).toEqual(pan);
        const out = settleOut(g, { from: 5, to: 3 }, pan);
        expect(out.panX).toBeCloseTo(pan.panX);
        expect(out.panY).toBeCloseTo(pan.panY);
    });
});

describe('measureBars', () => {
    /* jsdom lays nothing out: each part is given its box */
    const part = (cls: string, box: { top: number; h: number }, kids: HTMLElement[] = []) => {
        const el = document.createElement('div');
        el.className = cls;
        Object.defineProperty(el, 'offsetTop', { value: box.top });
        Object.defineProperty(el, 'offsetHeight', { value: box.h });
        el.append(...kids);
        return el;
    };

    it('MAP-583: the buttons and the place name are told from the rows that come and go', () => {
        const top = part('map-bar-top', { top: 14, h: 130 }, [
            part('map-floors-and-place', { top: 0, h: 40 }),
            part('panel-tools', { top: 0, h: 34 }),
            part('map-place-row', { top: 50, h: 26 }),
            part('map-floor-unvisited-row', { top: 100, h: 30 }),
        ]);
        const foot = part('map-bar-bottom', { top: 480, h: 106 }, [
            part('', { top: 0, h: 60 }),
            part('panel-tools', { top: 72, h: 34 }),
        ]);
        const stage = part('map-stage', { top: 0, h: 600 }, [top, foot]);
        expect(measureBars(stage, { stW: 400, stH: 600 })).toEqual({
            headH: 14 + 76,
            barH: 144,
            toolsH: 48,
            footH: 120,
            clearW: 400,
        });
    });

    it('a stage with no bars, or none laid out, gives the map all of it', () => {
        const none = { headH: 0, barH: 0, toolsH: 0, footH: 0, clearW: 400 };
        const size = { stW: 400, stH: 600 };
        expect(measureBars(document.createElement('div'), size)).toEqual(none);
    });

    it('MAP-583: the clear strip is told from each button, not from what comes and goes', () => {
        const wide = (cls: string, box: { left: number; w: number }, tag = 'button') => {
            const el = document.createElement(tag);
            el.className = cls;
            Object.defineProperty(el, 'offsetLeft', { value: box.left });
            Object.defineProperty(el, 'offsetWidth', { value: box.w });
            return el;
        };
        const measured = part('floor-measure', { top: 0, h: 0 }, [wide('', { left: 0, w: 390 })]);
        const corner = part('map-floors-and-place', { top: 0, h: 40 }, [
            measured,
            wide('map-place-caption', { left: 14, w: 100 }, 'span'),
        ]);
        const unvisited = part('map-floor-unvisited-row', { top: 50, h: 30 }, [
            wide('', { left: 14, w: 300 }),
        ]);
        const top = part('map-bar-top', { top: 14, h: 90 }, [corner, unvisited]);
        const tools = part('panel-tools', { top: 0, h: 34 }, [
            wide('', { left: 320, w: 66 }),
            wide('map-tool-passing', { left: 210, w: 60 }),
        ]);
        const foot = part('map-bar-bottom', { top: 550, h: 34 }, [tools]);
        const stage = part('map-stage', { top: 0, h: 600 }, [top, foot]);
        const strip = () => measureBars(stage, { stW: 400, stH: 600 }).clearW;
        /* the place name ends 86 px left of the middle, the nearest button is 120 px right of it */
        expect(strip()).toBe(2 * 86);
        tools.append(wide('', { left: 180, w: 60 }));
        expect(strip()).toBe(0);
    });
});
