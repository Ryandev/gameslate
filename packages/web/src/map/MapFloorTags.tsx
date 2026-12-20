import type { MapLayer } from '@gameslate/sdk';
import type { FloorChange } from '../nav/navMap.js';
import { projectWorldToMap3D, type MapView3D } from './map-projection.js';

/** What a floor change's tag says where the route leaves: "Up to Floor 3 · needs a small key". */
export function floorChangeLabel(change: FloorChange, toName: string): string {
    const verb = { up: 'Up to', down: 'Down to', level: 'To' }[change.direction];
    return `${verb} ${toName}${change.needs ? ` · needs ${change.needs}` : ''}`;
}

interface Tag {
    key: string;
    at: readonly [number, number, number];
    /** the floor tapping it shows */
    floor: string;
    label: string;
}

/**
 * Where the route leaves the shown floor (at the stairs or door, naming where it goes) and where
 * it arrives on it (naming where it came from), in the route banner's style (MAP-13). Tapping a
 * tag shows the floor it names.
 */
export function FloorChangeTags({
    changes,
    layer,
    layers,
    view,
    onShowFloor,
}: {
    changes: readonly FloorChange[];
    layer: MapLayer;
    layers: readonly MapLayer[];
    view: MapView3D;
    onShowFloor: (layerId: string) => void;
}) {
    /* the route's floors are the map's own (only its floors' walk graphs are loaded) */
    const name = (id: string) => layers.find(l => l.id === id)?.name ?? id;
    const tags = changes.flatMap((c, i): Tag[] => {
        if (c.from === layer.id)
            return [
                { key: `out-${i}`, at: c.at, floor: c.to, label: floorChangeLabel(c, name(c.to)) },
            ];
        if (c.to === layer.id)
            return [{ key: `in-${i}`, at: c.arrive, floor: c.from, label: `From ${name(c.from)}` }];
        return [];
    });
    return (
        <>
            {tags.map(t => {
                const uv = projectWorldToMap3D(view, {
                    x: t.at[0],
                    y: t.at[1],
                    z: t.at[2],
                    headingDeg: 0,
                });
                return (
                    <button
                        key={t.key}
                        type="button"
                        className="trail-tag map-floor-tag"
                        style={{
                            left: `${((uv.u / view.vbW) * 100).toFixed(2)}%`,
                            top: `${((uv.v / view.vbH) * 100).toFixed(2)}%`,
                        }}
                        onClick={e => {
                            e.stopPropagation();
                            onShowFloor(t.floor);
                        }}
                    >
                        <span className="trail-dot" aria-hidden="true" />
                        <span className="wayfind-title-txt">{t.label}</span>
                    </button>
                );
            })}
        </>
    );
}
