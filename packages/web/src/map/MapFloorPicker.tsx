import { useRef } from 'react';
import { joinLevels, type MapLayer } from '@mabelguide/sdk';
import { floorButtonLabels } from './floor-names.js';
import { moveAlongButtons } from '../widgets/groupArrows.js';
import {
    useFloorsFit,
    watchFloorsFitByLayout,
    type FloorsFitWatcher,
} from '../hooks/useFloorsFit.js';

export type MapFloorPickerProps = {
    floors: readonly MapLayer[];
    activeFloorId: string;
    /** the button's floor; tapping the shown floor's button again hands it back to the player's */
    onSelectFloor: (layerId: string) => void;
    placeTitle: string;
    /** how the buttons are judged to fit (MAP-16); tests inject an answer */
    watchFit?: FloorsFitWatcher;
};

/**
 * A place's floors: a button each while they fit on one line, else one dropdown (MAP-16). The
 * buttons drop the place's name the caption shows (MAP-15). A hidden copy of the buttons on one
 * line is what's measured, so the answer doesn't change with what's shown.
 */
export function MapFloorPicker(props: MapFloorPickerProps) {
    const { floors, activeFloorId } = props;
    const labels = floorButtonLabels(floors, props.placeTitle);
    const spaceRef = useRef<HTMLDivElement>(null);
    const rowRef = useRef<HTMLDivElement>(null);
    const fits = useFloorsFit(
        props.watchFit ?? watchFloorsFitByLayout,
        spaceRef,
        rowRef,
        labels.join('\n'),
    );
    /* the full name as the tooltip, where the button shows less */
    const fullName = (i: number) => {
        const floor = floors[i];
        const full = floor?.levels ? joinLevels(floor.levels) : floor?.name;
        return labels[i] === full ? undefined : full;
    };
    return (
        <div className="map-floors" ref={spaceRef}>
            <div className="seg-floors floor-measure" ref={rowRef} aria-hidden="true">
                {labels.map((label, i) => (
                    <span key={floors[i]?.id ?? i} className="fl-btn">
                        {label}
                    </span>
                ))}
            </div>
            {fits ? (
                <div
                    className="seg-floors"
                    role="tablist"
                    aria-label="Map Floors"
                    onKeyDown={moveAlongButtons}
                >
                    {floors.map((layer, i) => (
                        <button
                            key={layer.id}
                            type="button"
                            role="tab"
                            aria-selected={layer.id === activeFloorId}
                            className={`fl-btn ${layer.id === activeFloorId ? 'active' : ''}`}
                            title={fullName(i)}
                            onClick={() => props.onSelectFloor(layer.id)}
                        >
                            {labels[i]}
                        </button>
                    ))}
                </div>
            ) : (
                <div className="seg-floors fl-pick">
                    <select
                        className="fl-select active"
                        aria-label="Map floor"
                        value={activeFloorId}
                        onChange={e => props.onSelectFloor(e.currentTarget.value)}
                    >
                        {floors.map((layer, i) => (
                            <option key={layer.id} value={layer.id}>
                                {labels[i]}
                            </option>
                        ))}
                    </select>
                </div>
            )}
        </div>
    );
}
