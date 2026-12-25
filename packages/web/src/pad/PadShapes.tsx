import type { PadButton, PadShape } from '@gameslate/sdk';
import { TEXT_MIN } from './padLayout.js';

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

export function PadShapeEl({ shape, scale }: { shape: PadShape; scale: number }) {
    const cls = `pad-k-${shape.kind}`;
    const attrs = reactAttrs(shape.attrs);
    switch (shape.tag) {
        case 'path':
            return <path className={cls} {...attrs} />;
        case 'circle':
            return <circle className={cls} {...attrs} />;
        case 'rect':
            return <rect className={cls} {...attrs} />;
        case 'text': {
            const size = Number(attrs.fontSize ?? TEXT_MIN);
            return (
                <text className={cls} {...attrs} fontSize={Math.max(size, TEXT_MIN / scale)}>
                    {shape.text}
                </text>
            );
        }
    }
}

/** A button's own shapes, small, to lead its row or its box: its letter or shape, never decor. */
export function PadGlyph({ button, px = 32 }: { button: PadButton; px?: number }) {
    const hit = button.hit;
    const box =
        'r' in hit
            ? { x: hit.cx - hit.r, y: hit.cy - hit.r, w: 2 * hit.r, h: 2 * hit.r }
            : { x: hit.x, y: hit.y, w: hit.w, h: hit.h };
    const m = 6;
    const [w, h] = [box.w + 2 * m, box.h + 2 * m];
    return (
        <svg
            className="pad-glyph"
            viewBox={`${box.x - m} ${box.y - m} ${w} ${h}`}
            height={px}
            width={(px * w) / h}
            aria-hidden="true"
            focusable="false"
        >
            {button.shapes.map((s, i) => (
                <PadShapeEl key={i} shape={s} scale={px / h} />
            ))}
        </svg>
    );
}
