/*
 * Which part of the map the shaded ground's canvas covers (MAP-91): what the stage shows with some
 * room round it, not the whole map, which zoomed in would need a canvas of many thousand pixels or
 * be drawn blurred. Panning within the room moves the canvas with the map and redraws nothing.
 */

/** A part of the map in drawing units. */
export interface MapPart {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** A box on the page, in CSS pixels. */
export type PageBox = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

/** Room kept on each side of what the stage shows, as a share of the stage. */
const ROOM = 0.25;
const MAX_DPR = 2;
/** A canvas's longer side at most, in device pixels: a tablet's stage and its room fit. */
const MAX_CANVAS_PX = 4096;
/** Its device pixels in all, at most: a big tablet's would need hundreds of megabytes, sampled four
 * times and with its depth. */
const MAX_CANVAS_AREA = 6_000_000;
/** Zoomed by less than this share, the canvas is stretched rather than drawn again. */
const SAME_SCALE = 0.001;

export interface PartDrawn {
    part: MapPart;
    /** CSS pixels a drawing unit */
    scale: number;
}

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

/* the box of the map on the stage, `room` CSS pixels wider each way, in drawing units */
function shownPart(map: PageBox, stage: PageBox, vb: { w: number; h: number }, room: number) {
    const [sx, sy] = [vb.w / map.width, vb.h / map.height];
    const x = clamp((stage.left - map.left - room) * sx, vb.w);
    const y = clamp((stage.top - map.top - room) * sy, vb.h);
    return {
        x,
        y,
        w: clamp((stage.left + stage.width - map.left + room) * sx, vb.w) - x,
        h: clamp((stage.top + stage.height - map.top + room) * sy, vb.h) - y,
    };
}

const holds = (outer: MapPart, inner: MapPart): boolean =>
    outer.x <= inner.x &&
    outer.y <= inner.y &&
    outer.x + outer.w >= inner.x + inner.w &&
    outer.y + outer.h >= inner.y + inner.h;

/**
 * The part to draw now: `drawn` itself while it still holds what the stage shows at the same
 * scale, else a new one. With no stage to clip to, or the map turned, it is the whole map.
 */
export function partToDraw(o: {
    map: PageBox;
    stage: PageBox | null;
    vb: { w: number; h: number };
    drawn: PartDrawn | null;
}): PartDrawn {
    const { map, stage, vb, drawn } = o;
    const scale = map.width / vb.w;
    const same = drawn !== null && Math.abs(drawn.scale - scale) <= drawn.scale * SAME_SCALE;
    const whole = { x: 0, y: 0, w: vb.w, h: vb.h };
    if (!stage || map.width === 0 || map.height === 0) {
        return same && holds(drawn.part, whole) ? drawn : { part: whole, scale };
    }
    const shown = shownPart(map, stage, vb, 0);
    /* nothing of the map on the stage: whatever is drawn will do */
    if (same && (shown.w <= 0 || shown.h <= 0 || holds(drawn.part, shown))) return drawn;
    const part = shownPart(map, stage, vb, ROOM * Math.max(stage.width, stage.height));
    return { part: part.w > 0 && part.h > 0 ? part : whole, scale };
}

/** The canvas for a part, in device pixels: the screen's own, up to MAX_DPR and the two limits. */
export function canvasSizeFor(
    part: MapPart,
    scale: number,
    dpr: number,
): { pxW: number; pxH: number; pxPerCss: number } {
    const css = { w: part.w * scale, h: part.h * scale };
    const pxPerCss = Math.min(
        MAX_DPR,
        dpr,
        MAX_CANVAS_PX / Math.max(css.w, css.h, 1),
        Math.sqrt(MAX_CANVAS_AREA / Math.max(css.w * css.h, 1)),
    );
    return {
        pxW: Math.max(1, Math.round(css.w * pxPerCss)),
        pxH: Math.max(1, Math.round(css.h * pxPerCss)),
        pxPerCss,
    };
}
