import type { MapLayer } from '@gameslate/sdk';
import { IconLock } from '../icons.js';
import { floorExitLabel, type FloorExit } from '../nav/floorExits.js';
import type { FloorChange, RoutePoint } from '../nav/navMap.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';

/** What a floor change's tag says where the route leaves: "Up to Floor 3 · needs a small key". */
export function floorChangeLabel(change: FloorChange, toName: string): string {
    const verb = { up: 'Up to', down: 'Down to', level: 'To' }[change.direction];
    return `${verb} ${toName}${change.needs ? ` · needs ${change.needs}` : ''}`;
}

/** A tag's tap: the floor to show, and the world point to centre it on (MAP-315). */
export interface ShowFloor {
    floor: string;
    focus: RoutePoint;
}

/** What the floor tags are made from: the route's changes, the floor's own exits, and the tap. */
export interface FloorTags {
    changes: readonly FloorChange[];
    exits: readonly FloorExit[];
    onShowFloor: (to: ShowFloor) => void;
    /** the locked way that has said what it needs (MAP-352), kept by the panel so laying the labels
     * out again follows it */
    said: string | null;
    onSay: (key: string) => void;
}

/* A floor's name in a tag is its button's (MAP-15); the tags' floors are the map's own. */
const nameOf = (layers: readonly MapLayer[], id: string) =>
    layers.find(l => l.id === id)?.name ?? id;

function TagButton({
    at,
    view,
    className,
    label,
    onTap,
    children,
}: {
    at: RoutePoint;
    view: MapView3D;
    className: string;
    label?: string;
    onTap: () => void;
    children: React.ReactNode;
}) {
    const uv = projectWorldToMap3D(view, { x: at[0], y: at[1], z: at[2], headingDeg: 0 });
    return (
        <button
            type="button"
            className={`map-floor-anchor ${className}`}
            aria-label={label}
            style={{
                left: `${((uv.u / view.vbW) * 100).toFixed(2)}%`,
                top: `${((uv.v / view.vbH) * 100).toFixed(2)}%`,
            }}
            onClick={e => {
                e.stopPropagation();
                onTap();
            }}
        >
            <span className="trail-dot" aria-hidden="true" />
            <span className="trail-tag map-floor-label">{children}</span>
        </button>
    );
}

/**
 * Every way off the shown floor to another, without a route (MAP-312): an arrow and "To <floor>"
 * at the way's place. Tapping one shows that floor, centred on where it comes out.
 */
export function FloorExitTags({
    exits,
    layers,
    view,
    onShowFloor,
    said,
    onSay,
}: {
    exits: readonly FloorExit[];
    layers: readonly MapLayer[];
    view: MapView3D;
    onShowFloor: (to: ShowFloor) => void;
    said: string | null;
    onSay: (key: string) => void;
}) {
    /* MAP-352: a locked way says what it needs on the first tap and goes on the second */
    return (
        <>
            {exits.map((e, i) => {
                const { arrow, text, spoken, needs } = floorExitLabel(e, nameOf(layers, e.to));
                const key = `${e.to}@${e.at.join(',')}`;
                const tell = needs !== null && said !== key;
                return (
                    <TagButton
                        key={`exit-${i}`}
                        at={e.at}
                        view={view}
                        className="map-floor-exit"
                        label={spoken}
                        onTap={() =>
                            tell ? onSay(key) : onShowFloor({ floor: e.to, focus: e.arrive })
                        }
                    >
                        {arrow && (
                            <span className="map-floor-exit-arrow" aria-hidden="true">
                                {arrow}
                            </span>
                        )}
                        <span className="wayfind-title-txt">{text}</span>
                        {needs !== null && (
                            <span className="map-floor-exit-lock" aria-hidden="true">
                                <IconLock />
                            </span>
                        )}
                        {needs !== null && !tell && (
                            <span className="map-floor-exit-need">needs {needs}</span>
                        )}
                    </TagButton>
                );
            })}
        </>
    );
}

/**
 * Where the route leaves the shown floor (at the stairs or door, naming where it goes) and where
 * it arrives on it (naming where it came from), in the route banner's style (MAP-13), and the
 * floor's other ways to another floor (MAP-312). Tapping a tag shows the floor it names.
 */
export function FloorChangeTags({
    changes,
    exits,
    layer,
    layers,
    view,
    onShowFloor,
    said,
    onSay,
}: {
    changes: readonly FloorChange[];
    exits: readonly FloorExit[];
    layer: MapLayer;
    layers: readonly MapLayer[];
    view: MapView3D;
    onShowFloor: (to: ShowFloor) => void;
    said: string | null;
    onSay: (key: string) => void;
}) {
    const tags = changes.flatMap((c, i) => {
        if (c.from === layer.id)
            return [
                {
                    key: `out-${i}`,
                    at: c.at,
                    to: { floor: c.to, focus: c.arrive },
                    label: floorChangeLabel(c, nameOf(layers, c.to)),
                },
            ];
        if (c.to === layer.id)
            return [
                {
                    key: `in-${i}`,
                    at: c.arrive,
                    to: { floor: c.from, focus: c.at },
                    label: `From ${nameOf(layers, c.from)}`,
                },
            ];
        return [];
    });
    return (
        <>
            {tags.map(t => (
                <TagButton
                    key={t.key}
                    at={t.at}
                    view={view}
                    className="map-floor-tag"
                    onTap={() => onShowFloor(t.to)}
                >
                    <span className="wayfind-title-txt">{t.label}</span>
                </TagButton>
            ))}
            <FloorExitTags
                exits={exits}
                layers={layers}
                view={view}
                onShowFloor={onShowFloor}
                said={said}
                onSay={onSay}
            />
        </>
    );
}
