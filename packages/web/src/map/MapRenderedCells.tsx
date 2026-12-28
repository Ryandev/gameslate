import { useId } from 'react';
import type { CellView } from '@gameslate/sdk';
import type { ParsedVectorFloorplan, VectorShape } from './floorplan.js';
import type { MapView3D } from './map-projection.js';
import { UnexploredFog, VectorShapeEl } from './MapVectorShapes.js';

/* shapes with an area: a line or an open polyline cuts nothing out of a picture */
const CLIP_KINDS = new Set<VectorShape['kind']>(['rect', 'polygon', 'path', 'circle']);

/**
 * MAP-27: the render, cut to the shapes of the cells the level draws whole; a cell not explored
 * at level 2 is the fog the vector plan draws it as (MAP-19); a withheld cell is nothing. A shape naming no cell is drawn as the plan draws it and cuts nothing: it claims no
 * room, so it can't uncover the picture of one.
 */
export function RenderedCells({
    url,
    plan,
    view,
    cellView,
    pictureOnly = false,
}: {
    url: string;
    plan: ParsedVectorFloorplan;
    view: MapView3D;
    cellView: CellView;
    /** only the cut picture: the zoom's stand-in (MAP-564) draws no fog or shapes of its own */
    pictureOnly?: boolean;
}) {
    const clipId = `map-cells-${useId().replace(/:/g, '')}`;
    const shown = plan.shapes.filter(
        s => s.cell !== undefined && CLIP_KINDS.has(s.kind) && cellView(s.cell) === 'shown',
    );
    const untagged = pictureOnly ? [] : plan.shapes.filter(s => s.cell === undefined);
    const fog = pictureOnly ? [] : plan.shapes.filter(s => cellView(s.cell) === 'masked');
    return (
        <svg
            className="map-vector-svg map-rendered-cells"
            viewBox={`0 0 ${view.vbW} ${view.vbH}`}
            preserveAspectRatio="none"
        >
            {untagged.map((s, idx) => (
                <VectorShapeEl key={`u${idx}`} shape={s} unexplored={false} />
            ))}
            <defs>
                <clipPath id={clipId}>
                    {shown.map((s, idx) => (
                        <ClipShape key={idx} shape={s} />
                    ))}
                </clipPath>
            </defs>
            <image
                href={url}
                x="0"
                y="0"
                width={view.vbW}
                height={view.vbH}
                preserveAspectRatio="none"
                clipPath={`url(#${clipId})`}
            />
            <UnexploredFog shapes={fog} />
        </svg>
    );
}

function ClipShape({ shape: s }: { shape: VectorShape }) {
    const props = { ...s.attrs, ...(s.cell !== undefined ? { 'data-cell': s.cell } : {}) };
    switch (s.kind) {
        case 'rect':
            return <rect {...props} />;
        case 'polygon':
            return <polygon {...props} />;
        case 'circle':
            return <circle {...props} />;
        case 'path':
            return <path {...props} />;
        case 'line':
        case 'polyline':
            return null;
    }
}
