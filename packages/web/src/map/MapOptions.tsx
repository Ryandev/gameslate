import { useId, type ReactNode } from 'react';
import type { MapLayer } from '@mabelguide/sdk';
import { IconClose } from '../icons.js';
import { OptionToggle } from '../panels/PanelChrome.js';
import { GROUP_BELOW_ZOOM } from './map-clusters.js';
import { MAP_MODE_LABEL, modePicked, modeShown, withModePicked, type MapMode } from './map-mode.js';
import type { MapOptions, MapPanelProps } from './map-types.js';

/* Map Options: how the map is drawn ("Map view") and which pins show ("POIs"), MAP-33. */

/* the options a switch turns: the yes-or-no ones */
type MapOptionKey = {
    [K in keyof MapOptions]-?: MapOptions[K] extends boolean | undefined ? K : never;
}[keyof MapOptions];
/* On unless switched off: these default to on for devices that never saved them. */
const DEFAULT_ON = new Set<MapOptionKey>([
    'enable3dGestures',
    'showPlaceNames',
    'showHealthBars',
    'showFloorExits',
    'showNextMark',
]);
type OptionRow = readonly [MapOptionKey, string];
/* MAP-33: the switches for how the map is drawn, apart from which pins show */
const AREA_NAMES_ROW: OptionRow = ['showPlaceNames', 'Area names'];
const HEALTH_BARS_ROW: OptionRow = ['showHealthBars', 'Health bars'];
const LEVEL_BAR_ROW: OptionRow = ['showLevelBar', 'Level bar'];
/* MAP-316 */
const FLOOR_EXITS_ROW: OptionRow = ['showFloorExits', 'Ways to other floors'];
/* MAP-394 */
const NEXT_MARK_ROW: OptionRow = ['showNextMark', 'Mark where Next is'];
const VIEW_ROWS: readonly OptionRow[] = [
    ['showWalkedTrail', 'Walked trail'],
    ['enable3dGestures', 'Two-finger rotate & 3D tilt'],
];
/* which pins show: the POIs */
const POI_ROWS: readonly OptionRow[] = [
    ['showUncollected', 'Objective & item chests'],
    ['showSecrets', 'Secrets & collectibles'],
    ['showCustomNotes', 'Personal notes'],
    ['showNpcs', 'People'],
    ['showEnemies', 'Enemies'],
    ['showEntryExits', 'Entrances & warps'],
    ['hideCompleted', 'Hide completed markers'],
];

/* MAP-194, MAP-195: a bar's switch, offered only where the game or pack has that bar */
const barRows = (p: { hasHealthBars?: boolean; hasLevelBar?: boolean }): OptionRow[] => [
    ...(p.hasHealthBars ? [HEALTH_BARS_ROW] : []),
    ...(p.hasLevelBar ? [LEVEL_BAR_ROW] : []),
];

/* MAP-31, MAP-316: the switches for what the map draws on it, each offered only where it applies */
const drawingRows = (p: {
    hasPlaceNames: boolean;
    hasFloorExits?: boolean;
    hasNextMark?: boolean;
}): OptionRow[] => [
    ...(p.hasPlaceNames ? [AREA_NAMES_ROW] : []),
    ...(p.hasFloorExits ? [FLOOR_EXITS_ROW] : []),
    ...(p.hasNextMark ? [NEXT_MARK_ROW] : []),
];

/** MAP-29, MAP-33: a list of map cells' switch: "Areas not explored", the list named when several. */
export const cellListLabel = (title: string, lists: number) =>
    lists > 1 ? `Areas not explored: ${title}` : 'Areas not explored';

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

function OptionRows(props: {
    rows: readonly OptionRow[];
    options: MapOptions;
    onChange: (next: MapOptions) => void;
}) {
    const { options } = props;
    return props.rows.map(([key, label]) => {
        const checked = DEFAULT_ON.has(key) ? options[key] !== false : Boolean(options[key]);
        return (
            <OptionToggle
                key={key}
                label={label}
                checked={checked}
                onToggle={() =>
                    props.onChange({
                        ...options,
                        [key]: !checked,
                        ...(key === 'showLevelBar' ? { levelBarChosen: true } : {}),
                    })
                }
            />
        );
    });
}

/** A named group of Map Options' switches, read out as one (MAP-33). */
function OptionGroup(props: { heading: ReactNode; children: ReactNode }) {
    const id = useId();
    return (
        <div className="pop-group" role="group" aria-labelledby={id}>
            <div id={id} className="pop-subtitle pop-group-head">
                {props.heading}
            </div>
            {props.children}
        </div>
    );
}

/** The mode picker: Render, Outline and Hybrid, the one on ticked (MAP-211). */
function MapModeRows(props: {
    modes: readonly MapMode[];
    opensAs: MapLayer['opensAs'];
    options: MapOptions;
    onChange: (next: MapOptions) => void;
}) {
    const { options, opensAs } = props;
    const shown = modeShown(props.modes, modePicked(options, opensAs));
    return props.modes.map(mode => (
        <OptionToggle
            key={mode}
            label={MAP_MODE_LABEL[mode]}
            checked={shown === mode}
            onToggle={() => props.onChange(withModePicked(options, mode, opensAs))}
        />
    ));
}

interface MapOptionsPopoverProps {
    options: MapOptions;
    onChange: (next: MapOptions) => void;
    /** the modes the shown floor has (MAP-211, MAP-218): none or one, and the row isn't offered */
    modes: readonly MapMode[];
    /** how the shown floor opens (MAP-591): its pick is apart from the other floors' */
    opensAs?: MapLayer['opensAs'];
    /** whether the shown floor names its places (MAP-31): "Area names" turns them */
    hasPlaceNames: boolean;
    /** whether a live enemy carries health (MAP-194): "Health bars" turns its bars */
    hasHealthBars?: boolean;
    /** whether the pack names level progress (MAP-195): "Level bar" turns it */
    hasLevelBar?: boolean;
    /** whether the place has more than one floor (MAP-316): "Ways to other floors" turns their tags */
    hasFloorExits?: boolean;
    /** whether the pack has a walkthrough, whose NEXT the map can mark (MAP-394): "Mark where Next is" */
    hasNextMark?: boolean;
    markedPinCount: number;
    onResetMarkedPins: () => void;
    onClose: () => void;
    /** the pack's pin categories with whether each is shown now */
    categories: ReadonlyArray<{ id: string; label: string; shown: boolean }>;
    onToggleCategory: (id: string, shown: boolean) => void;
    /** each list whose rows are map cells, and whether its switch is on (MAP-29) */
    cellLists: ReadonlyArray<{ id: string; title: string; shown: boolean }>;
    onToggleCellList: (id: string, shown: boolean) => void;
}

/**
 * How the map is drawn ("Map view": Render, Outline or Hybrid, area names, areas not explored, the
 * trail, grouping, gestures), then which pins show ("POIs"); also resets the pins marked done by
 * hand. A switch shows only where the map has what it turns (MAP-33).
 */
export function MapOptionsPopover(props: MapOptionsPopoverProps) {
    const { options, onChange } = props;
    const drawing = drawingRows(props);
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
            <OptionGroup heading="Map view">
                {props.modes.length > 1 && (
                    <MapModeRows
                        modes={props.modes}
                        opensAs={props.opensAs}
                        options={options}
                        onChange={onChange}
                    />
                )}
                <OptionRows rows={drawing} options={options} onChange={onChange} />
                {props.cellLists.map(l => (
                    <OptionToggle
                        key={l.id}
                        label={cellListLabel(l.title, props.cellLists.length)}
                        checked={l.shown}
                        onToggle={() => props.onToggleCellList(l.id, !l.shown)}
                    />
                ))}
                <OptionRows rows={VIEW_ROWS} options={options} onChange={onChange} />
                <OptionRows rows={barRows(props)} options={options} onChange={onChange} />
                <PinGroupingSlider
                    belowZoom={options.groupPinsBelowZoom}
                    onChange={groupPinsBelowZoom => onChange({ ...options, groupPinsBelowZoom })}
                />
            </OptionGroup>
            <OptionGroup
                heading={
                    <>
                        POI<span className="pop-subtitle-lower">s</span>
                    </>
                }
            >
                <OptionRows rows={POI_ROWS} options={options} onChange={onChange} />
                {props.categories.map(c => (
                    <OptionToggle
                        key={c.id}
                        label={c.label}
                        checked={c.shown}
                        onToggle={() => props.onToggleCategory(c.id, !c.shown)}
                    />
                ))}
            </OptionGroup>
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

/** The pack's pin categories as POI switches, and what turning one saves for this game. */
export const pinCategoryOptions = (
    p: Pick<MapPanelProps, 'pinCategories' | 'mapOptions' | 'gameId' | 'onChangeMapOptions'>,
    categoryShown: (id: string) => boolean,
) => ({
    categories: p.pinCategories.map(c => ({ ...c, shown: categoryShown(c.id) })),
    onToggleCategory: (id: string, shown: boolean) =>
        p.onChangeMapOptions({
            ...p.mapOptions,
            pinCategories: { ...p.mapOptions.pinCategories, [`${p.gameId ?? ''}:${id}`]: shown },
        }),
});
