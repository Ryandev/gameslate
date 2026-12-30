import { placeToOpen } from '@mabelguide/sdk';
import type { useVisiblePins } from '../hooks/useVisiblePins.js';
import type { MapPopovers } from '../hooks/useMapPopovers.js';
import type { MapPanelProps } from './map-types.js';
import { nextOf } from './nextOf.js';

type VisiblePins = ReturnType<typeof useVisiblePins>;

/** "Open map": the place the pin stands for, shown as a visited place (MAP-499). Nothing where the
 * card's pin opens none. */
export function OpenMapButton({
    opensPlace,
    onOpenPlace,
    close,
}: {
    opensPlace?: string | null;
    onOpenPlace?: (placeId: string) => void;
    close: () => void;
}) {
    if (!opensPlace || !onOpenPlace) return null;
    return (
        <button
            type="button"
            className="spot-action-btn open-map-btn"
            onClick={() => {
                onOpenPlace(opensPlace);
                close();
            }}
        >
            Open map
        </button>
    );
}

type CardProps = Pick<MapPanelProps, 'nextPinId' | 'nextStepTitle' | 'locationId' | 'openPlace'>;

/** What a pin card is given beyond the pin: the words of a route to a held pin (Next's pin, the
 * card's place, SPOILERS-72) and "Open map" for the place the pin opens, where the level draws the
 * pin by name (`viewOf` is 'shown': a pin a route or nudge spotlit is still held back) and the plugin has a map for the place, which is reached or the level is Everything (`placeOpenable`: MAP-499, MAP-492). */
export function spotCardExtras(
    p: CardProps,
    spotCard: NonNullable<MapPopovers['spotCard']>,
    pins: VisiblePins,
    onSharedFloor = false,
) {
    const lm = spotCard.payload.landmark;
    const open = p.openPlace;
    return {
        next: nextOf(p),
        placeId: p.locationId,
        noRoute: onSharedFloor,
        ...(lm && open
            ? {
                  opensPlace: placeToOpen(
                      lm,
                      id => open.hasMap(id) && pins.placeMarks.openable(id),
                      pins.viewOf(lm) === 'shown',
                  ),
                  onOpenPlace: open.open,
              }
            : {}),
    };
}
