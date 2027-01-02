import { useRef } from 'react';
import type { Place } from '../app-props.js';
import { useFloorsFit, watchFloorsFitByLayout } from '../hooks/useFloorsFit.js';
import { moveAlongButtons } from '../widgets/groupArrows.js';

const AREA = 'area';

/**
 * MAP-310: while the Map shows a place the player isn't in, its tabs are the player's own place's
 * floors (or the place itself, with one floor) and the other place's, selected. Picking one of
 * the player's ends the visit; the other place's name is the tab, so no name plate repeats it.
 * As with floors (MAP-16): when they don't fit one line, the set is one dropdown on the place,
 * every name in full.
 */
export function MapViewedTabs({
    title,
    viewed,
}: {
    title: string;
    viewed: NonNullable<Place['viewed']>;
}) {
    const spaceRef = useRef<HTMLDivElement>(null);
    const rowRef = useRef<HTMLDivElement>(null);
    const labels = [...viewed.tabs.map(t => t.label), title];
    const fits = useFloorsFit(watchFloorsFitByLayout, spaceRef, rowRef, labels.join('\n'));
    return (
        <div className="map-floors" ref={spaceRef}>
            <div className="seg-floors floor-measure" ref={rowRef} aria-hidden="true">
                {labels.map((label, i) => (
                    <span key={i} className="fl-btn tab-size">
                        {label}
                    </span>
                ))}
            </div>
            {fits ? (
                <div
                    className="seg-floors seg-viewed"
                    role="tablist"
                    aria-label="Map"
                    onKeyDown={moveAlongButtons}
                >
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
            ) : (
                <div className="seg-floors fl-pick">
                    <select
                        className="fl-select active"
                        aria-label="Map"
                        value={AREA}
                        onChange={e => {
                            const id = e.currentTarget.value;
                            if (id !== AREA) viewed.onPick(id.slice('tab:'.length));
                        }}
                    >
                        {viewed.tabs.map(tab => (
                            <option key={tab.id} value={`tab:${tab.id}`}>
                                {tab.label}
                            </option>
                        ))}
                        <option value={AREA}>{title}</option>
                    </select>
                </div>
            )}
        </div>
    );
}
