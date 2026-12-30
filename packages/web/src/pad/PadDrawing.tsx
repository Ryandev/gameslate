import { PADS, type PadId, type PadShape } from '@mabelguide/sdk';
import { useId } from 'react';
import { PadShapeEl } from './PadShapes.js';
import type { PadLayout } from './padLayout.js';

/* The drawn pad: its body, its buttons, the lines to the labels and the tap areas (PADREF-01 to
 * 05, 09). One SVG at the layout's px size; the pad itself is drawn in the pad's own units under
 * one scale, the lines in px so they keep one thickness. Labels are HTML beside it (PadPanel). */

interface DrawingProps {
    pad: PadId;
    layout: PadLayout;
    /** buttons with a shown use: the rest are faint (PADREF-14) */
    doing: ReadonlySet<string>;
    /** the buttons lit: the tapped target's */
    lit: ReadonlySet<string>;
    /** the label keys whose line is lit */
    litLabels: ReadonlySet<string>;
    /** tap targets that can be tapped */
    tappable: ReadonlySet<string>;
    onTap: (target: string) => void;
}

const classes = (...c: (string | false)[]) => c.filter(Boolean).join(' ');

function Shapes({
    shapes,
    scale,
    behind,
}: {
    shapes: readonly PadShape[];
    scale: number;
    behind?: boolean;
}) {
    return shapes.map((s, i) => <PadShapeEl key={i} shape={s} scale={scale} behind={behind} />);
}

function TapAreas({
    taps,
    tappable,
    onTap,
}: Pick<DrawingProps, 'tappable' | 'onTap'> & { taps: PadLayout['taps'] }) {
    return taps
        .filter(t => tappable.has(t.id))
        .map(t =>
            'r' in t.area ? (
                <circle
                    key={t.id}
                    className="pad-tap"
                    data-tap={t.id}
                    cx={t.area.cx}
                    cy={t.area.cy}
                    r={t.area.r}
                    onClick={() => onTap(t.id)}
                />
            ) : (
                <rect
                    key={t.id}
                    className="pad-tap"
                    data-tap={t.id}
                    x={t.area.x}
                    y={t.area.y}
                    width={t.area.w}
                    height={t.area.h}
                    onClick={() => onTap(t.id)}
                />
            ),
        );
}

export function PadDrawing({ pad, layout, doing, lit, litLabels, tappable, onTap }: DrawingProps) {
    const p = PADS[pad];
    const s = layout.scale;
    const clip = `pad-${useId().replace(/\W/g, '')}`;
    const [, vy = 0] = p.viewBox.split(' ').map(Number);
    const [ox, oy] = layout.origin;
    const at = `translate(${ox} ${oy - vy * s}) scale(${s})`;
    const button = (b: (typeof p.buttons)[number]) => (
        <g
            key={b.id}
            data-button={b.id}
            className={classes(
                'pad-button',
                `is-${b.layer}`,
                lit.has(b.id) && 'is-lit',
                !doing.has(b.id) && 'is-faint',
            )}
        >
            <Shapes shapes={b.shapes} scale={s} behind={b.layer === 'behind'} />
        </g>
    );
    return (
        <svg
            className="pad-svg"
            width={layout.width}
            height={layout.height}
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            aria-hidden="true"
            focusable="false"
        >
            {/* the body first, then the lines, then the buttons over their lines' start, so a line
             * begins at its button's edge and never runs over its symbol */}
            <g transform={at}>
                {p.buttons.filter(b => b.layer === 'behind').map(button)}
                <path className="pad-body" d={p.body} />
                <Shapes shapes={p.decor} scale={s} />
            </g>
            {/* the halo is the paper's colour, for a line over the pad (PADREF-64): kept inside the
             * body, and the body's edge drawn again over it, so it rubs out no outline (PADREF-88) */}
            <clipPath id={clip}>
                <path d={p.body} transform={at} />
            </clipPath>
            <g clipPath={`url(#${clip})`}>
                {layout.labels.map(l => (
                    <polyline
                        key={`halo-${l.key}`}
                        className="pad-halo"
                        points={l.line.map(([x, y]) => `${x},${y}`).join(' ')}
                    />
                ))}
            </g>
            <path className="pad-body is-edge" d={p.body} transform={at} />
            {layout.labels.map(l => (
                <polyline
                    key={l.key}
                    data-line={l.key}
                    className={classes(
                        'pad-line',
                        litLabels.has(l.key) && 'is-lit',
                        p.buttons.some(b => b.id === l.key && b.layer === 'underneath') &&
                            'is-underneath',
                    )}
                    points={l.line.map(([x, y]) => `${x},${y}`).join(' ')}
                />
            ))}
            <g transform={at}>
                {p.buttons.filter(b => b.layer !== 'behind').map(button)}
                {p.groups.map(g => (
                    <g key={g.id} className="pad-mark" data-group={g.id}>
                        <PadShapeEl shape={g.mark} scale={s} />
                    </g>
                ))}
            </g>
            <TapAreas taps={layout.taps} tappable={tappable} onTap={onTap} />
        </svg>
    );
}
