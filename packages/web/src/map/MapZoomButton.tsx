import { IconZoom } from '../icons.js';
import { ZOOM_LEVELS } from './zoomPresets.js';

/** The Map's one zoom button (MAP-43): a tap goes a level closer, and after the closest back to the
 * whole map. Its dots say which level the Map is at; after a pinch, the closest one passed. */
export function MapZoomButton(props: {
    /** counted from 0 */
    step: number;
    onTap: () => void;
}) {
    const steps = ZOOM_LEVELS.length;
    const last = props.step === steps - 1;
    return (
        <button
            type="button"
            className="map-zoom"
            aria-label={`Zoom: step ${props.step + 1} of ${steps}`}
            title={last ? 'Back to the whole map' : 'Zoom in a step'}
            onClick={props.onTap}
        >
            <IconZoom out={last} />
            <span className="map-zoom-steps" aria-hidden="true">
                {ZOOM_LEVELS.map((level, i) => (
                    <i key={level} className={i <= props.step ? 'is-lit' : ''} />
                ))}
            </span>
        </button>
    );
}
