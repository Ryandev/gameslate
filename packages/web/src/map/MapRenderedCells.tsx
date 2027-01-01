import { useId } from 'react';
import { layerNamesCell, type CellView, type MapLayer } from '@mabelguide/sdk';
import type { ParsedVectorFloorplan, VectorShape } from './floorplan.js';
import type { MapView3D } from './map-projection.js';
import { UnexploredFog, VectorShapeEl } from './MapVectorShapes.js';

/* shapes with an area: a line or an open polyline cuts nothing out of a picture */
const CLIP_KINDS = new Set<VectorShape['kind']>(['rect', 'polygon', 'path', 'circle']);

/**
 * MAP-590: the shapes the picture and its fog are cut to. A cell with an area of its own in the
 * drawing is that, not what the plan draws of it, but only where the layer says when the cell is
 * drawn: an area may be there only to mark a cell of a list (MAP-29), and would uncover its room.
 */
function cutShapes(plan: ParsedVectorFloorplan, layer: MapLayer): VectorShape[] {
    const areas = plan.cellAreas.filter(s => s.cell !== undefined && layerNamesCell(layer, s.cell));
    const withArea = new Set(areas.map(s => s.cell));
    /* an area is never drawn, so it has no paint: its fog is the whole of it */
    const filled = areas.map(s => ({ ...s, paint: { stroke: 'none' } }));
    return [...plan.shapes.filter(s => !withArea.has(s.cell)), ...filled];
}

/** The shapes the picture is cut to: what `RenderedCells` draws of the picture, and so the one
 * answer to "is anything of this floor drawn" (SPOILERS-85). */
export function shownClipShapes(
    plan: ParsedVectorFloorplan,
    layer: MapLayer,
    cellView: CellView,
): VectorShape[] {
    return cutShapes(plan, layer).filter(
        s => s.cell !== undefined && CLIP_KINDS.has(s.kind) && cellView(s.cell) === 'shown',
    );
}

/**
 * MAP-27: the render, cut to the shapes of the cells the level draws whole; a cell not explored
 * at level 2 is the fog the vector plan draws it as (MAP-19); a withheld cell is nothing. A shape
 * naming no cell is drawn as the plan draws it and cuts nothing: it claims no room, so it can't
 * uncover the picture of one.
 */
export function RenderedCells({
    url,
    plan,
    view,
    cellView,
    pictureOnly = false,
    frame,
    covered,
}: {
    url: string;
    plan: ParsedVectorFloorplan;
    view: MapView3D;
    cellView: CellView;
    /** only the cut picture: the zoom's stand-in (MAP-564) draws no fog or shapes of its own */
    pictureOnly?: boolean;
    /** the part of the drawing to fit in the box, whole; none: all of it, stretched to the box
     * (the Map's) */
    frame?: { x: number; y: number; w: number; h: number } | undefined;
    /** cells whose close picture has faded in over this one: their flat drawing is cut away (MAP-614) */
    covered?: ReadonlySet<string>;
}) {
    const clipId = `map-cells-${useId().replace(/:/g, '')}`;
    const cut = cutShapes(plan, view.layer);
    const shown = shownClipShapes(plan, view.layer, cellView).filter(
        s => !(covered && s.cell !== undefined && covered.has(s.cell)),
    );
    const untagged = pictureOnly ? [] : plan.shapes.filter(s => s.cell === undefined);
    const fog = pictureOnly ? [] : cut.filter(s => cellView(s.cell) === 'masked');
    return (
        <svg
            className="map-vector-svg map-rendered-cells"
            viewBox={
                frame
                    ? `${frame.x} ${frame.y} ${frame.w} ${frame.h}`
                    : `0 0 ${view.vbW} ${view.vbH}`
            }
            preserveAspectRatio={frame ? 'xMidYMid meet' : 'none'}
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
