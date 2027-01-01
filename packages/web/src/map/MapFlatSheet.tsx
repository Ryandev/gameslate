import { useEffect } from 'react';
import type { CellView } from '@mabelguide/sdk';
import type { FlatPiece, FlatSheet } from './flat-sheet.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';
import { useLatest } from '../hooks/useLatest.js';

/* left off each side of a piece's picture, in its pixels, and what is left stretched over the whole
 * piece: at the very edge a browser may draw a line of the piece beside it in the picture */
const EDGE_PX = 0.5;

/** The SVG matrix that lays a piece's pixels where the view, however tilted, shows the piece. */
export function pieceTransform(piece: FlatPiece, view: MapView3D): string {
    const { corner, across, down, y, tile } = piece;
    const at = (side: readonly [number, number]) =>
        projectWorldToMap3D(view, { x: corner[0] + side[0], y, z: corner[1] + side[1] });
    const o = at([0, 0]);
    const a = at(across);
    const d = at(down);
    return `matrix(${[
        (a.u - o.u) / tile[2],
        (a.v - o.v) / tile[2],
        (d.u - o.u) / tile[3],
        (d.v - o.v) / tile[3],
        o.u,
        o.v,
    ]
        .map(n => Number(n.toFixed(5)))
        .join(' ')})`;
}

/**
 * A floor whose mesh is a flat picture (MAP-598), drawn with ordinary images however it is turned:
 * the pieces the spoiler level draws, bottom to top.
 */
export function MapFlatSheet({
    sheet,
    view,
    cellView,
}: {
    sheet: FlatSheet;
    view: MapView3D;
    cellView: CellView;
}) {
    return (
        <svg
            className="map-vector-svg map-flat-sheet"
            viewBox={`0 0 ${view.vbW} ${view.vbH}`}
            preserveAspectRatio="none"
        >
            {sheet.pieces.map((piece, i) => {
                if (cellView(piece.cell) !== 'shown') return null;
                const [x, y] = piece.tile;
                const [w, h] = [piece.tile[2] - 2 * EDGE_PX, piece.tile[3] - 2 * EDGE_PX];
                if (w <= 0 || h <= 0) return null;
                return (
                    <g key={i} transform={pieceTransform(piece, view)}>
                        <svg
                            width={piece.tile[2]}
                            height={piece.tile[3]}
                            viewBox={`${x + EDGE_PX} ${y + EDGE_PX} ${w} ${h}`}
                            preserveAspectRatio="none"
                        >
                            <image
                                href={sheet.pictureUrl}
                                width={sheet.pictureW}
                                height={sheet.pictureH}
                            />
                        </svg>
                    </g>
                );
            })}
        </svg>
    );
}

/** Draws nothing: tells the view the height the sheet turns about, as a 3D mesh does once loaded. */
export function SheetCentre({
    sheet,
    onCenterYLoaded,
}: {
    sheet: FlatSheet;
    onCenterYLoaded: (y: number) => void;
}) {
    const told = useLatest(onCenterYLoaded);
    useEffect(() => told.current(sheet.centerY), [sheet, told]);
    return null;
}
