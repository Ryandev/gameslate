import { AskOnly } from '../chat/canAsk.js';
import type { ReactNode, RefObject } from 'react';
import { levelAbove, type MapLayer } from '@mabelguide/sdk';
import type { Camera3DAngles } from './map-projection.js';
import { IconClose, IconCompass, IconLayers, IconLocate, IconPin, IconSliders } from '../icons.js';
import { MAP_MODE_LABEL, nextMode, type MapMode } from './map-mode.js';
import { MapViewedTabs } from './MapViewedTabs.js';
import { MapFloorPicker } from './MapFloorPicker.js';
import { floorButtonLabels } from './floor-names.js';
import { PlaceCaption } from '../panels/PlaceCaption.js';
import type { Place } from '../app-props.js';

/* The map's bottom bar: the active route banner and the camera tools. */

/**
 * The route or spotlight label; while wayfinding, a compass arrow and distance readout that the
 * animation loop (useMapAnimation) turns and fills every frame through the refs.
 */
export function RouteBanner(props: {
    label: string;
    wayfinding: boolean;
    arrowRef: RefObject<SVGSVGElement | null>;
    distanceRef: RefObject<HTMLSpanElement | null>;
    onCenter: () => void;
    onClear: () => void;
}) {
    const { wayfinding } = props;
    return (
        <div className={`trail-tag ${wayfinding ? 'is-wayfind-hud' : ''}`}>
            {wayfinding ? (
                <span className="wayfind-compass-ring" aria-hidden="true">
                    <svg
                        ref={props.arrowRef}
                        viewBox="0 0 18 18"
                        width="16"
                        height="16"
                        className="wayfind-compass-svg"
                    >
                        <polygon points="9,1.8 14.2,14.8 9,11.8 3.8,14.8" fill="#C83E2B" />
                    </svg>
                </span>
            ) : (
                <span className="trail-dot" />
            )}
            <button
                type="button"
                className="trail-tag-label"
                title="Center map on destination"
                onClick={props.onCenter}
            >
                <span className="wayfind-title-txt">{props.label}</span>
                {wayfinding && <span ref={props.distanceRef} className="wayfind-dist-mono" />}
            </button>
            <button
                type="button"
                className="plain-icon-btn"
                aria-label="Clear route"
                onClick={props.onClear}
            >
                <IconClose />
            </button>
        </div>
    );
}

/* Tilt toggles a 46° cutaway (keeping any rotation); flat is pitch 90, north up. */
const nextTilt = (prev: Camera3DAngles): Camera3DAngles =>
    prev.pitchDeg < 85 ? { yawDeg: 0, pitchDeg: 90 } : { yawDeg: prev.yawDeg || 24, pitchDeg: 46 };

type CameraToolsProps = {
    hasMeshLayer: boolean;
    isTiltedOrRotated: boolean;
    angles: Camera3DAngles;
    setAngles: (next: Camera3DAngles | ((prev: Camera3DAngles) => Camera3DAngles)) => void;
    /** the modes this level has (none to switch between with the one kind), MAP-211 */
    modes: readonly MapMode[];
    mode: MapMode;
    onChangeMode: (mode: MapMode) => void;
    follow: boolean;
    onToggleFollow: () => void;
    zoomPct: number;
    /** the whole map, dragged from its middle */
    offMiddle: boolean;
    onResetView: () => void;
};

/* Tilt (with a 3D mesh) or back to North (after a twist), and the Render / Outline / Hybrid switch. */
function ViewModeButtons(props: CameraToolsProps) {
    const { angles } = props;
    const tilted = angles.pitchDeg < 85;
    return (
        <>
            {props.hasMeshLayer && (
                <button
                    type="button"
                    className={`tool-btn ${tilted ? 'active' : ''}`}
                    title="Tilt 3D geometry (or drag up/down & twist with two fingers)"
                    onClick={() => props.setAngles(nextTilt)}
                >
                    <IconCompass />
                    <span>{tilted ? `${Math.round(angles.pitchDeg)}°` : 'Tilt'}</span>
                </button>
            )}
            {!props.hasMeshLayer && props.isTiltedOrRotated && (
                <button
                    type="button"
                    className="tool-btn active map-tool-passing"
                    title="Reset North orientation"
                    onClick={() => props.setAngles({ yawDeg: 0, pitchDeg: 90 })}
                >
                    <IconCompass />
                    <span>North</span>
                </button>
            )}
            {props.modes.length > 1 && (
                <button
                    type="button"
                    className={`tool-btn ${props.mode === 'outline' ? '' : 'active'}`}
                    title="Switch between Render, Outline and Hybrid"
                    onClick={() => props.onChangeMode(nextMode(props.modes, props.mode))}
                >
                    <IconLayers />
                    <span>{MAP_MODE_LABEL[props.mode]}</span>
                </button>
            )}
        </>
    );
}

/**
 * Tilt / North, Render, Outline or Hybrid, follow the player, and back to the whole map once zoomed or
 * dragged off its middle.
 * No + and − buttons: the map zooms by pinch, double-tap or double-click, the wheel, and + and −
 * with the keyboard on it (MAP-43); without them the row stays one row on a phone (MAP-44).
 */
export function CameraTools(props: CameraToolsProps) {
    const zoomText = `${Math.round(props.zoomPct / 10) / 10}×`;
    return (
        <div className="panel-tools">
            {/* first in the row, which is held at its right end: one that came last would push the
             * others toward the map, and the map's room would shrink (MAP-583) */}
            {(props.zoomPct > 103 || props.offMiddle) && (
                <button
                    type="button"
                    className="tool-btn mono-btn map-tool-passing"
                    aria-label={`${zoomText}: back to the whole map`}
                    title="Back to the whole map (pinch, double-tap, the wheel, or + and − zoom it)"
                    onClick={props.onResetView}
                >
                    {zoomText}
                </button>
            )}
            <ViewModeButtons {...props} />
            <button
                type="button"
                className={`tool-btn ${props.follow ? 'active' : ''}`}
                title="Follow player position"
                onClick={props.onToggleFollow}
            >
                <IconLocate />
                <span>Follow</span>
            </button>
        </div>
    );
}

/** Where the place's tab replaces the name plate under floor buttons, the plate's room stays, so
 * nothing under the bar moves (MAP-310). */
function PlateRoomKept({ viewed }: { viewed: Place['viewed'] }) {
    if (!viewed || viewed.tabs.length < 2) return null;
    return (
        <div className="map-place-row" aria-hidden="true">
            <span className="map-place-caption is-ghost">M</span>
        </div>
    );
}

/* the place and the floor shown: a floor named as its place says it once, and one that begins with
 * the place's name is said as it is, so no name reads twice (MAP-627) */
function heldBackCaption(place: string, floor: string): string {
    const same = (a: string, b: string) =>
        a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;
    if (same(floor, place)) return place;
    if (same(floor.slice(0, place.length), place)) return floor;
    /* the place's name begins with the floor's, as a whole word ("Indoors, Old Silent Hill" and "Indoors") */
    if (same(place.slice(0, floor.length), floor) && !/\p{L}/u.test(place.charAt(floor.length)))
        return place;
    return `${place}, ${floor}`;
}

/* the level above the floor shown, where the pack gives levels and the buttons are there to sit over
 * it (MAP-37); else the place's own name, a lone floor's only name on the map; when the buttons are
 * missing because the other floors are held back, the floor shown beside the place, as text (MAP-627) */
function captionTitleOf(
    props: { place: Place; otherFloorsHeldBack?: boolean },
    hasFloorButtons: boolean,
    shown: MapLayer | undefined,
): string {
    if (hasFloorButtons && shown) {
        const above = levelAbove(shown);
        if (above) return above;
    }
    if (!hasFloorButtons && props.otherFloorsHeldBack && shown) {
        const label = floorButtonLabels([shown], props.place.title)[0];
        if (label) return heldBackCaption(props.place.title, label);
    }
    return props.place.title;
}

/** Floor tabs, Note and, with an AI set up, Nudge (CHAT-13); in single-panel mode also the panel options and settings. */
export function MapTopBar(props: {
    floors: readonly MapLayer[];
    activeFloorId: string;
    onSelectFloor: (layerId: string) => void;
    noteActive: boolean;
    onNote: () => void;
    nudgeActive: boolean;
    onNudge: () => void;
    place: Place;
    /** the place has more floors than the list draws: they wait to be found (MAP-627) */
    otherFloorsHeldBack?: boolean;
    optionsOpen: boolean;
    onToggleOptions: () => void;
    /** the bars that go under the area name, in the bar's own column (MAP-130) */
    children?: ReactNode;
}) {
    const hasFloorButtons = props.floors.length > 1 || props.place.viewed !== undefined;
    /* the level above the floor shown, where the pack gives levels and the buttons are there to sit
     * over it (MAP-37); else the place's own name, a lone floor's only name on the map */
    const shown = props.floors.find(f => f.id === props.activeFloorId);
    const captionTitle = captionTitleOf(props, hasFloorButtons, shown);
    const placeCaption = <PlaceCaption title={captionTitle} />;
    const { viewed } = props.place;
    return (
        <div className={`map-bar-top ${hasFloorButtons ? '' : 'has-place-in-corner'}`}>
            <div className="map-floors-and-place">
                {/* one floor switches nothing: its button only repeated the place (MAP-06) */}
                {viewed && <MapViewedTabs title={props.place.title} viewed={viewed} />}
                {hasFloorButtons && !viewed && (
                    <MapFloorPicker
                        floors={props.floors}
                        activeFloorId={props.activeFloorId}
                        onSelectFloor={props.onSelectFloor}
                        placeTitle={props.place.title}
                    />
                )}
                {/* with no floor buttons the place takes their corner (MAP-09) */}
                {!hasFloorButtons && placeCaption}
            </div>
            <div className="panel-tools">
                <button
                    type="button"
                    className={`tool-btn ${props.noteActive ? 'active' : ''}`}
                    aria-label="Note"
                    title="Drop a breadcrumb note at your position (or long-press / right-click any spot on the map)"
                    onClick={props.onNote}
                >
                    <IconPin />
                    <span>Note</span>
                </button>
                <AskOnly>
                    <button
                        type="button"
                        className={`tool-btn ${props.nudgeActive ? 'active' : ''}`}
                        aria-label="Nudge"
                        title="Get a subtle nudge on what to do next"
                        onClick={props.onNudge}
                    >
                        <IconCompass />
                        <span>Nudge</span>
                    </button>
                </AskOnly>
                <button
                    type="button"
                    className={`tool-btn icon-only ${props.optionsOpen ? 'active' : ''}`}
                    aria-label="Map panel options"
                    title="Map panel options"
                    onClick={props.onToggleOptions}
                >
                    <IconSliders />
                </button>
            </div>
            {/* under the floor buttons, its own row the whole width: beside the tools a phone had
             * no room for both */}
            {hasFloorButtons && !viewed && <div className="map-place-row">{placeCaption}</div>}
            <PlateRoomKept viewed={viewed} />
            {props.children}
        </div>
    );
}
