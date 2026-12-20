/* The route line: a dashed red line over a dark casing of the same dash (MAP-48), so it reads
 * on mid-lightness ground. useMapAnimation sets both paths' `d` every frame. */
import type { RefObject } from 'react';

const ROUTE_CASING = 'rgba(12, 12, 36, 0.7)';

const SHARED = {
    fill: 'none',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    strokeDasharray: '8 6',
    vectorEffect: 'non-scaling-stroke',
    d: '',
} as const;

export function MapRouteLine(props: {
    casingRef: RefObject<SVGPathElement | null>;
    lineRef: RefObject<SVGPathElement | null>;
}) {
    return (
        <>
            <path
                ref={props.casingRef}
                className="map-route-casing"
                stroke={ROUTE_CASING}
                strokeWidth="5"
                {...SHARED}
            />
            <path
                ref={props.lineRef}
                className="map-route-line"
                stroke="#C83E2B"
                strokeWidth="3"
                {...SHARED}
            />
        </>
    );
}
