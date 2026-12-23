import type { VectorShape } from './floorplan.js';

/*
 * MAP-19: a cell not explored, at level 2, is its shape in one flat fog: what's left, never what
 * it is. Every unexplored shape is inked in the fog colour, fill where it had a fill and line where
 * it had a line, and they're drawn together in one group (`.map-unexplored`) that is faded as a
 * whole, so shapes that overlap don't darken and its rooms' lines don't read as rooms.
 */
export const FOG_INK = 'var(--plan-line-muted)';

/* a shape with no fill is filled (SVG's default black); one with no stroke has no line */
function fogPaint(paint: VectorShape['paint']): VectorShape['paint'] {
    return {
        fill: paint.fill === 'none' ? 'none' : FOG_INK,
        stroke: paint.stroke === undefined || paint.stroke === 'none' ? 'none' : FOG_INK,
    };
}

export function VectorShapeEl({
    shape: s,
    unexplored,
}: {
    shape: VectorShape;
    unexplored: boolean;
}) {
    const props = {
        ...s.attrs,
        style: unexplored ? fogPaint(s.paint) : s.paint,
        ...(s.cell !== undefined ? { 'data-cell': s.cell } : {}),
        ...(unexplored ? { className: 'is-unexplored' } : {}),
    };
    switch (s.kind) {
        case 'rect':
            return <rect {...props} />;
        case 'line':
            return <line {...props} />;
        case 'polygon':
            return <polygon {...props} />;
        case 'polyline':
            return <polyline {...props} />;
        case 'circle':
            return <circle {...props} />;
        case 'path':
            return <path {...props} />;
    }
}

/** The cells not explored, as one fog (MAP-19); nothing when there are none. */
export function UnexploredFog({ shapes }: { shapes: readonly VectorShape[] }) {
    if (shapes.length === 0) return null;
    return (
        <g className="map-unexplored">
            {shapes.map((s, idx) => (
                <VectorShapeEl key={idx} shape={s} unexplored />
            ))}
        </g>
    );
}
