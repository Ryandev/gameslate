import type { PadButton, PadShape } from '@mabelguide/sdk';
import { useLayoutEffect, useRef, useState } from 'react';
import { TEXT_MIN } from './padLayout.js';

interface Box {
    x: number;
    y: number;
    w: number;
    h: number;
}

/* The pad's shapes as React SVG (the app blocks raw HTML insertion, so no markup strings). Each
 * kind of shape takes its look from pad.css: ours alone, no maker's mark or colour (PADREF-11). */

/** One shape. A letter is never drawn under TEXT_MIN px: `scale` is px per unit (PADREF-05). */
/** A shape's attributes as React props: `font-size` is `fontSize` there. */
function reactAttrs(attrs: PadShape['attrs']): Record<string, string | number> {
    return Object.fromEntries(
        Object.entries(attrs).map(([k, v]) => [
            k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()),
            v,
        ]),
    );
}

/** A shoulder button drawn behind another: its outline's closing line (the bottom edge) is not
 * stroked, so the button in front hides it and only the sides and the top show (PADREF-59). */
const openedAtBottom = (d: unknown) => String(d).replace(/\s*Z\s*$/i, '');

export function PadShapeEl({
    shape,
    scale,
    behind = false,
    grow = Infinity,
    centre,
}: {
    shape: PadShape;
    scale: number;
    behind?: boolean;
    /** the most a letter is grown by to reach TEXT_MIN px: a small picture's letter stays inside
     * its outline (PADREF-65); none given, as much as it takes */
    grow?: number;
    /** where a letter's middle goes, in place of its own spot (PADREF-89) */
    centre?: { x: number; y: number };
}) {
    const cls = `pad-k-${shape.kind}`;
    const attrs = reactAttrs(shape.attrs);
    switch (shape.tag) {
        case 'path':
            return behind && shape.kind === 'outline' ? (
                <>
                    <path className={`${cls} is-fill`} {...attrs} />
                    <path className={`${cls} is-edge`} {...attrs} d={openedAtBottom(attrs.d)} />
                </>
            ) : (
                <path className={cls} {...attrs} />
            );
        case 'circle':
            return <circle className={cls} {...attrs} />;
        case 'rect':
            return <rect className={cls} {...attrs} />;
        case 'text': {
            const size = Number(attrs.fontSize ?? TEXT_MIN);
            const fontSize = Math.min(Math.max(size, TEXT_MIN / scale), size * grow);
            const middle = centre && { x: centre.x, y: centre.y + (CAPITAL_HEIGHT * fontSize) / 2 };
            return (
                <text className={cls} {...attrs} {...middle} fontSize={fontSize}>
                    {shape.text}
                </text>
            );
        }
    }
}

const MARGIN = 6;
/** how tall a capital or a digit of the app's font is, of its size */
const CAPITAL_HEIGHT = 0.7;
/** a letter on a small picture grows by 1.5 at most: more and it sticks out of the outline */
const GLYPH_GROW = 1.5;

/** A button's own shapes, small, to lead its row or its box: its letter or shape, never decor.
 * Framed on where the shapes are drawn: a shoulder button's shape lies off its tap area, so the
 * area alone cut it off (read from the drawn shapes once they are, the area before). */
export function PadGlyph({ button, px = 32 }: { button: PadButton; px?: number }) {
    const hit = button.hit;
    const area =
        'r' in hit
            ? { x: hit.cx - hit.r, y: hit.cy - hit.r, w: 2 * hit.r, h: 2 * hit.r }
            : { x: hit.x, y: hit.y, w: hit.w, h: hit.h };
    const [drawn, setDrawn] = useState<Box | null>(null);
    const [outline, setOutline] = useState<Box | null>(null);
    const shapes = useRef<SVGGElement>(null);
    useLayoutEffect(() => {
        const g = shapes.current;
        if (g === null || typeof g.getBBox !== 'function') return;
        const b = g.getBBox();
        if (b.width > 0 && b.height > 0) setDrawn({ x: b.x, y: b.y, w: b.width, h: b.height });
        const o = g.querySelector<SVGGraphicsElement>('.pad-k-outline')?.getBBox();
        if (o) setOutline({ x: o.x, y: o.y, w: o.width, h: o.height });
    }, [button]);
    const box = drawn ?? area;
    /* a shoulder button's letter is set for the whole pad, where the button in front hides the lower
     * part of its shape; alone, the shape is whole and its letter goes in the middle (PADREF-89) */
    const centre =
        button.layer === 'behind' && outline
            ? { x: outline.x + outline.w / 2, y: outline.y + outline.h / 2 }
            : undefined;
    const [w, h] = [box.w + 2 * MARGIN, box.h + 2 * MARGIN];
    return (
        <svg
            className="pad-glyph"
            viewBox={`${box.x - MARGIN} ${box.y - MARGIN} ${w} ${h}`}
            height={px}
            width={(px * w) / h}
            aria-hidden="true"
            focusable="false"
        >
            <g ref={shapes}>
                {button.shapes.map((s, i) => (
                    <PadShapeEl
                        key={i}
                        shape={s}
                        scale={px / h}
                        grow={GLYPH_GROW}
                        centre={centre}
                    />
                ))}
            </g>
        </svg>
    );
}
