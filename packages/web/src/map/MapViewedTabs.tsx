import type { Place } from '../app-props.js';

/**
 * MAP-310: while the Map shows a place the player isn't in, its tabs are the player's own place's
 * floors (or the place itself, with one floor) and the other place's, selected. Picking one of
 * the player's ends the visit; the other place's name is the tab, so no name plate repeats it.
 */
export function MapViewedTabs({
    title,
    viewed,
}: {
    title: string;
    viewed: NonNullable<Place['viewed']>;
}) {
    return (
        <div className="map-floors">
            <div className="seg-floors seg-viewed" role="tablist" aria-label="Map">
                {viewed.tabs.map(tab => (
                    <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={false}
                        className="fl-btn"
                        onClick={() => viewed.onPick(tab.id)}
                    >
                        {tab.label}
                    </button>
                ))}
                <button
                    type="button"
                    role="tab"
                    aria-selected={true}
                    className="fl-btn active"
                    title={title}
                >
                    {title}
                </button>
            </div>
        </div>
    );
}
