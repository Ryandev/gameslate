import type { ReactNode } from 'react';
import type { ParsedVectorFloorplan } from './floorplan.js';
import type { BaseMapProps } from './MapLayers.js';
import { RenderedCells } from './MapRenderedCells.js';
import { CloseUpPictures, useCloseUp } from './useCloseUp.js';

/**
 * A picture of the ground with its stand-in beneath (MAP-564): the same picture, laid out at the
 * size it was last drawn sharp and stretched to the live zoom, shown only while a zoom is under way
 * (`.is-zooming` on the viewport). It is the same element as the real one, so a room the spoiler
 * level hides is hidden in it too (MAP-567).
 */
export function GroundStandIn({ stand, children }: { stand: ReactNode; children: ReactNode }) {
    return (
        <div className="map-ground">
            {children}
            <div className="map-standin" aria-hidden="true">
                {stand}
            </div>
        </div>
    );
}

/** The render cut to the cells drawn, with the rooms' close pictures over it once zoomed in (MAP-614). */
export function RenderedGround(
    props: BaseMapProps & { renderedUrl: string; plan: ParsedVectorFloorplan },
) {
    const { view, cellView, plan, renderedUrl } = props;
    const pictures = useCloseUp(props.closeUp ?? null);
    const covered = new Set(pictures.filter(p => p.covering).map(p => p.cell));
    return (
        <GroundStandIn
            stand={
                <RenderedCells
                    url={renderedUrl}
                    plan={plan}
                    view={view}
                    cellView={cellView}
                    pictureOnly
                />
            }
        >
            <RenderedCells
                url={renderedUrl}
                plan={plan}
                view={view}
                cellView={cellView}
                covered={covered.size > 0 ? covered : undefined}
            />
            {view.layer.closeUp && (
                <CloseUpPictures
                    pictures={pictures}
                    cells={view.layer.closeUp.cells}
                    vbW={view.vbW}
                    vbH={view.vbH}
                />
            )}
        </GroundStandIn>
    );
}
