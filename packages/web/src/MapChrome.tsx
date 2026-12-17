import type { RefObject } from 'react';
import type { MapLayer } from '@gameslate/sdk';
import type { Camera3DAngles } from './map-projection.js';
import {
    IconCheck,
    IconClose,
    IconCompass,
    IconLayers,
    IconLocate,
    IconMinus,
    IconPin,
    IconPlus,
    IconSliders,
} from './icons.js';
import { GROUP_BELOW_ZOOM } from './map-clusters.js';
import type { MapOptions } from './map-types.js';
import { MapFloorPicker } from './MapFloorPicker.js';
import { PlaceCaption } from './panels/PlaceCaption.js';
import type { Place } from './app-props.js';

/* The map's bottom bar: the active route banner and the camera tools. */

const ZOOM_STEP = 1.35;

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
    hasRenderedLayer: boolean;
    showRendered3d: boolean;
    onToggleRendered: () => void;
    follow: boolean;
    onToggleFollow: () => void;
    zoomPct: number;
    onZoom: (factor: number) => void;
    onResetView: () => void;
};

/* Tilt (with a 3D mesh) or back to North (after a twist), and the Drawn / Outline switch. */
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
                    className="tool-btn active"
                    title="Reset North orientation"
                    onClick={() => props.setAngles({ yawDeg: 0, pitchDeg: 90 })}
                >
                    <IconCompass />
                    <span>North</span>
                </button>
            )}
            {props.hasRenderedLayer && (
                <button
                    type="button"
                    className={`tool-btn ${props.showRendered3d ? 'active' : ''}`}
                    title="Switch between the drawn map and the outline"
                    onClick={props.onToggleRendered}
                >
                    <IconLayers />
                    <span>{props.showRendered3d ? 'Drawn' : 'Outline'}</span>
                </button>
            )}
        </>
    );
}

/** Tilt / North, drawn map vs outline, follow the player, zoom in/out and reset. */
export function CameraTools(props: CameraToolsProps) {
    return (
        <div className="panel-tools">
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
            <button
                type="button"
                className="tool-btn icon-only"
                aria-label="Zoom in"
                onClick={() => props.onZoom(ZOOM_STEP)}
            >
                <IconPlus />
            </button>
            <button
                type="button"
                className="tool-btn icon-only"
                aria-label="Zoom out"
                onClick={() => props.onZoom(1 / ZOOM_STEP)}
            >
                <IconMinus />
            </button>
            {props.zoomPct > 103 && (
                <button
                    type="button"
                    className="tool-btn mono-btn"
                    aria-label="Reset zoom"
                    onClick={props.onResetView}
                >
                    {Math.round(props.zoomPct / 10) / 10}×
                </button>
            )}
        </div>
    );
}

type MapOptionKey = keyof MapOptions;
/* On unless switched off: these default to on for devices that never saved them. */
const DEFAULT_ON = new Set<MapOptionKey>(['preferRenderedMaps', 'enable3dGestures']);
const OPTION_ROWS: ReadonlyArray<readonly [MapOptionKey, string]> = [
    ['enable3dGestures', 'Two-finger rotate & 3D tilt'],
    ['showUncollected', 'Objective & item chests'],
    ['showSecrets', 'Points of interest'],
    ['showCustomNotes', 'Personal notes'],
    ['showNpcs', 'NPCs'],
    ['showEnemies', 'Enemies'],
    ['showEntryExits', 'Entrances & warps'],
    ['hideCompleted', 'Hide completed markers'],
    ['showWalkedTrail', 'Walked trail'],
];

const groupingLabel = (belowZoom: number) =>
    belowZoom <= GROUP_BELOW_ZOOM.min ? 'Off' : `below ${belowZoom}×`;

/** How far zoomed out nearby pins merge into count bubbles (all the way left: never). */
function PinGroupingSlider(props: { belowZoom: number; onChange: (belowZoom: number) => void }) {
    return (
        <label className="opt-slider-row">
            <span className="opt-slider-head">
                <span>Group nearby pins</span>
                <span className="opt-slider-value">{groupingLabel(props.belowZoom)}</span>
            </span>
            <input
                type="range"
                min={GROUP_BELOW_ZOOM.min}
                max={GROUP_BELOW_ZOOM.max}
                step={GROUP_BELOW_ZOOM.step}
                value={props.belowZoom}
                onChange={e => props.onChange(Number(e.target.value))}
            />
        </label>
    );
}

function ResetMarkedPinsRow(props: { count: number; onReset: () => void }) {
    return (
        <div className="opt-footer-row">
            <button
                type="button"
                className="tool-btn"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={props.onReset}
            >
                <span>Reset marked pins ({props.count})</span>
            </button>
        </div>
    );
}

function OptionSwitch(props: { label: string; on: boolean; onToggle: () => void }) {
    return (
        <button type="button" className="opt-row-btn" onClick={props.onToggle}>
            <span>{props.label}</span>
            <span className={`chk ${props.on ? 'on' : ''}`}>{props.on ? <IconCheck /> : null}</span>
        </button>
    );
}

/** Which pins and overlays the map shows; also resets the pins marked done by hand. */
export function MapOptionsPopover(props: {
    options: MapOptions;
    onChange: (next: MapOptions) => void;
    /** The illustrated 3D render is only offered when this device has local map renders. */
    hasLocalMaps: boolean;
    markedPinCount: number;
    onResetMarkedPins: () => void;
    onClose: () => void;
    /** the pack's pin categories with whether each is shown now */
    categories: ReadonlyArray<{ id: string; label: string; shown: boolean }>;
    onToggleCategory: (id: string, shown: boolean) => void;
    /** each list whose rows are map cells, as "<title> left", and whether it's on (MAP-29) */
    cellLists: ReadonlyArray<{ id: string; title: string; shown: boolean }>;
    onToggleCellList: (id: string, shown: boolean) => void;
}) {
    const { options } = props;
    const rows: ReadonlyArray<readonly [MapOptionKey, string]> = props.hasLocalMaps
        ? [['preferRenderedMaps', 'Drawn map'], ...OPTION_ROWS]
        : OPTION_ROWS;
    return (
        <div className="panel-config-pop" onClick={e => e.stopPropagation()}>
            <div className="pop-title">
                <span>Map Options</span>
                <button
                    type="button"
                    className="plain-icon-btn"
                    aria-label="Close"
                    onClick={props.onClose}
                >
                    <IconClose />
                </button>
            </div>
            {rows.map(([key, label]) => {
                const checked = DEFAULT_ON.has(key)
                    ? options[key] !== false
                    : Boolean(options[key]);
                return (
                    <OptionSwitch
                        key={key}
                        label={label}
                        on={checked}
                        onToggle={() => props.onChange({ ...options, [key]: !checked })}
                    />
                );
            })}
            {props.cellLists.map(l => (
                <OptionSwitch
                    key={l.id}
                    label={`${l.title} left`}
                    on={l.shown}
                    onToggle={() => props.onToggleCellList(l.id, !l.shown)}
                />
            ))}
            <PinGroupingSlider
                belowZoom={options.groupPinsBelowZoom}
                onChange={groupPinsBelowZoom => props.onChange({ ...options, groupPinsBelowZoom })}
            />
            {props.categories.length > 0 && <div className="pop-subtitle">Show on map</div>}
            {props.categories.map(c => (
                <OptionSwitch
                    key={c.id}
                    label={c.label}
                    on={c.shown}
                    onToggle={() => props.onToggleCategory(c.id, !c.shown)}
                />
            ))}
            {props.markedPinCount > 0 && (
                <ResetMarkedPinsRow
                    count={props.markedPinCount}
                    onReset={() => {
                        props.onResetMarkedPins();
                        props.onClose();
                    }}
                />
            )}
        </div>
    );
}

/** Floor tabs, Note and Nudge; in single-panel mode also the panel options and settings. */
export function MapTopBar(props: {
    floors: readonly MapLayer[];
    activeFloorId: string;
    onSelectFloor: (layerId: string) => void;
    noteActive: boolean;
    onNote: () => void;
    nudgeActive: boolean;
    onNudge: () => void;
    place: Place;
    optionsOpen: boolean;
    onToggleOptions: () => void;
}) {
    const hasFloorButtons = props.floors.length > 1;
    const placeCaption = (
        <PlaceCaption title={props.place.title} lastPlayed={props.place.lastPlayed} />
    );
    return (
        <div className={`map-bar-top ${hasFloorButtons ? '' : 'has-place-in-corner'}`}>
            <div className="map-floors-and-place">
                {/* one floor switches nothing: its button only repeated the place (MAP-06) */}
                {hasFloorButtons && (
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
            {hasFloorButtons && <div className="map-place-row">{placeCaption}</div>}
        </div>
    );
}
