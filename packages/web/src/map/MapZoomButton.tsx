import { IconZoom } from '../icons.js';

/** The Map's one zoom button (MAP-43): a tap goes a step closer, and after the closest back to the
 * whole map. Its dots say which step the Map is at; after a pinch, the closest one passed. */
export function MapZoomButton(props: {
    /** counted from 0 */
    step: number;
    steps: number;
    onTap: () => void;
}) {
    const last = props.step === props.steps - 1;
    return (
        <button
            type="button"
            className="map-zoom"
            aria-label={`Zoom: step ${props.step + 1} of ${props.steps}`}
            title={last ? 'Back to the whole map' : 'Zoom in a step'}
            onClick={props.onTap}
        >
            <IconZoom out={last} />
            <span className="map-zoom-steps" aria-hidden="true">
                {Array.from({ length: props.steps }, (_, i) => (
                    <i key={i} className={i <= props.step ? 'is-lit' : ''} />
                ))}
            </span>
        </button>
    );
}
