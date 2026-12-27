import type { MapLayer } from '@gameslate/sdk';
import { IconFloorDrop, IconFloorLevel, IconLock, IconStairs } from '../icons.js';
import { floorExitLabel, type FloorExit } from '../nav/floorExits.js';
import { opposite, sideOf, wayName, wayNames } from '../nav/wayNames.js';
import type { FloorChange, RoutePoint } from '../nav/navMap.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';

/**
 * What a floor change's tag says where the route leaves: only where it goes, "Up to Floor 3", as
 * every other tag does; what the way needs is in the route line's own words (MAP-469).
 */
export function floorChangeLabel(change: Pick<FloorChange, 'direction'>, toName: string): string {
    const verb = { up: 'Up to', down: 'Down to', drop: 'Down to', level: 'To' }[change.direction];
    return `${verb} ${toName}`;
}

/** A tag's tap: the floor to show, and the world point to centre it on (MAP-315). */
export interface ShowFloor {
    floor: string;
    focus: RoutePoint;
}

export interface LitEnd {
    at: RoutePoint;
    to: string;
}

/** What the floor tags are made from: the route's changes, the floor's own exits, and the tap. */
export interface FloorTags {
    changes: readonly FloorChange[];
    exits: readonly FloorExit[];
    onShowFloor: (to: ShowFloor) => void;
    /** the far end of the way just taken, for a moment (MAP-450): the place of its link and the
     * floor it leads to (the floor just left) */
    lit: LitEnd | null;
    /** the place is visited from another, so its floors have no buttons to name (MAP-317) */
    visiting: boolean;
}

/** Whether a tag stands for the lit link: it leads to the same floor, and is at its place or at
 * one of the ways merged into it (two ways at one spot to different floors are two tags). */
const isLit = (lit: LitEnd | null, to: string, at: RoutePoint, members?: readonly RoutePoint[]) =>
    lit !== null &&
    lit.to === to &&
    (members ?? [at]).some(m => m.every((n, k) => n === lit.at[k]));

/* A floor's name in a tag is its button's (MAP-15); the tags' floors are the map's own. */
const nameOf = (layers: readonly MapLayer[], id: string) =>
    layers.find(l => l.id === id)?.name ?? id;

/* What the round mark shows where the words do not fit (MAP-369, MAP-524): steps going up or down,
 * for an arrow alone reads as north or south on a map seen from above. */
function MarkIcon({ direction }: { direction: FloorChange['direction'] }) {
    switch (direction) {
        case 'up':
        case 'down':
            return <IconStairs to={direction} />;
        case 'drop':
            return <IconFloorDrop />;
        case 'level':
            return <IconFloorLevel />;
    }
}

/* The way back, where a route arrives: a fall has none, so its landing shows the drop. */
const BACK = { up: 'down', down: 'up', level: 'level', drop: 'drop' } as const;

function TagButton({
    at,
    view,
    className,
    label,
    direction,
    lit,
    onTap,
    children,
}: {
    at: RoutePoint;
    view: MapView3D;
    className: string;
    label?: string;
    /** which way it goes, for the round mark */
    direction: FloorChange['direction'];
    lit: boolean;
    onTap: () => void;
    children: React.ReactNode;
}) {
    const uv = projectWorldToMap3D(view, { x: at[0], y: at[1], z: at[2], headingDeg: 0 });
    return (
        <button
            type="button"
            className={`map-floor-anchor ${className}${lit ? ' is-lit' : ''}`}
            aria-label={label}
            data-direction={direction}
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
            <span className="map-floor-mark" aria-hidden="true">
                <MarkIcon direction={direction} />
            </span>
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
    lit,
    visiting = false,
}: {
    exits: readonly FloorExit[];
    layers: readonly MapLayer[];
    view: MapView3D;
    onShowFloor: (to: ShowFloor) => void;
    lit: LitEnd | null;
    visiting?: boolean;
}) {
    /* MAP-317: a visited place's floors have no buttons, and the player's own place may have a floor
     * of the same name: its tags say the way (with a count), never a name */
    const ways = wayNames(exits, layers, exits[0]?.from ?? '');
    return (
        <>
            {exits.map((e, i) => {
                const { arrow, text, spoken, locked } = floorExitLabel(
                    e,
                    visiting ? (ways[i] ?? '') : nameOf(layers, e.to),
                    visiting,
                );
                return (
                    <TagButton
                        key={`exit-${i}`}
                        at={e.at}
                        view={view}
                        className="map-floor-exit"
                        label={spoken}
                        direction={e.direction}
                        lit={isLit(lit, e.to, e.at, e.members)}
                        onTap={() => onShowFloor({ floor: e.to, focus: e.arrive })}
                    >
                        {arrow && (
                            <span className="map-floor-exit-arrow" aria-hidden="true">
                                {arrow}
                            </span>
                        )}
                        <span className="wayfind-title-txt">
                            <span className="map-floor-to">To </span>
                            {text.replace(/^To /, '')}
                        </span>
                        {locked && (
                            <span className="map-floor-exit-lock" aria-hidden="true">
                                <IconLock />
                            </span>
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
    lit,
    visiting,
}: {
    changes: readonly FloorChange[];
    exits: readonly FloorExit[];
    layer: MapLayer;
    layers: readonly MapLayer[];
    view: MapView3D;
    onShowFloor: (to: ShowFloor) => void;
    lit: LitEnd | null;
    visiting: boolean;
}) {
    const tags = changes.flatMap((c, i) => {
        if (c.from === layer.id)
            return [
                {
                    key: `out-${i}`,
                    direction: c.direction,
                    at: c.at,
                    to: { floor: c.to, focus: c.arrive },
                    label: floorChangeLabel(
                        c,
                        visiting ? wayName(sideOf(c.direction), 1, false) : nameOf(layers, c.to),
                    ),
                },
            ];
        if (c.to === layer.id)
            return [
                {
                    key: `in-${i}`,
                    direction: BACK[c.direction],
                    at: c.arrive,
                    to: { floor: c.from, focus: c.at },
                    label: `From ${visiting ? wayName(opposite(c.direction), 1, false) : nameOf(layers, c.from)}`,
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
                    label={t.label}
                    direction={t.direction}
                    lit={isLit(lit, t.to.floor, t.at)}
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
                lit={lit}
                visiting={visiting}
            />
        </>
    );
}
