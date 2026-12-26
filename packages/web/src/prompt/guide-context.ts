import type { Catalogue, GameState, MapLandmark, ReferenceEntry } from '@gameslate/sdk';
import type { LocationMap } from '../chat/nudge.js';
import { findPinOnMap } from '../chat/nudge.js';
import { isLandmarkHidden } from '../ai/llm.js';
import { makeIconUrl, type ImageExt } from '../widgets/common.js';

/** What the Reference and Walkthrough widgets need from the app, so they stay generic. */
export interface GuideContext {
    /** the in-game icon for a catalogue item, when the player's extracted assets have it */
    iconFor: (itemId: string) => string | null;
    /** a picture by its icon id (a Ref entry's own `icon`), when the player's assets have it */
    iconSrc: (icon: string) => string | null;
    itemLabel: (itemId: string) => string;
    /** the pin on the map the player is on now; null when it's elsewhere or not built */
    pinHere: (pinId: string, locationId: string | undefined) => MapLandmark | null;
    routeTo: (lm: MapLandmark) => void;
    locationName: (locationId: string) => string | undefined;
    /** whether the player is in this location now */
    isHere: (locationId: string) => boolean;
    /** ITEMS-75: how to open the pin on another area's map, wherever the grey text would name the
     * area, when its map has the pin; null (grey text only) otherwise */
    otherArea?: (pinId: string, locationId: string) => (() => void) | null;
    ask: (prompt: string) => void;
    /** the catalogue's item names, picked out in a line of guide text as a game's text box does */
    keyNames: readonly string[];
}

export interface GuideContextDeps {
    catalogue: Catalogue | undefined;
    gameId: string | null;
    localIcons: ReadonlySet<string>;
    imageExt: ImageExt;
    gameState: GameState | null;
    locMap: LocationMap | undefined;
    locationNames:
        Readonly<Record<string, { name?: string; map?: LocationMap } | undefined>> | undefined;
    /** opens the Map on that area's pin (ITEMS-76); absent: no area is opened */
    showInArea?: (locationId: string, lm: MapLandmark, layerId: string) => void;
    routeTo: (lm: MapLandmark) => void;
    ask: (prompt: string) => void;
}

export function guideContext(deps: GuideContextDeps): GuideContext {
    const items = new Map((deps.catalogue?.items ?? []).map(i => [i.id, i]));
    const iconSrc = makeIconUrl(deps.gameId, deps.localIcons, deps.imageExt);
    return {
        iconFor: itemId => iconSrc(items.get(itemId)?.icon),
        iconSrc,
        itemLabel: itemId => items.get(itemId)?.label ?? itemId,
        pinHere: (pinId, locationId) => {
            const here = deps.gameState?.locationId;
            if (!deps.locMap || (locationId !== undefined && locationId !== here)) return null;
            const lm = findPinOnMap(deps.locMap, m => m.id === pinId)?.lm;
            /* MAP-381: a pin the pack hides now is not there, as on the Map */
            if (!lm || isLandmarkHidden(lm, deps.gameState, deps.catalogue?.pinRules ?? [])) {
                return null;
            }
            return lm;
        },
        otherArea: (pinId, locationId) => {
            const area = deps.locationNames?.[locationId];
            const { showInArea } = deps;
            if (!showInArea || !area?.map || !area.name) return null;
            if (deps.gameState?.locationId === locationId) return null;
            const found = findPinOnMap(area.map, m => m.id === pinId);
            return found ? () => showInArea(locationId, found.lm, found.layerId) : null;
        },
        routeTo: deps.routeTo,
        locationName: id => deps.locationNames?.[id]?.name,
        isHere: id => deps.gameState?.locationId === id,
        ask: deps.ask,
        keyNames: (deps.catalogue?.items ?? []).map(i => i.label),
    };
}

/** A Ref entry's picture: its item's, else its own `icon`; an item's wins even when the player's
 * assets lack it, as the schema says (QUEST-08). */
export function entryIconSrc(
    guide: GuideContext,
    entry: Pick<ReferenceEntry, 'item' | 'icon'>,
): string | null {
    if (entry.item !== undefined) return guide.iconFor(entry.item);
    return entry.icon === undefined ? null : guide.iconSrc(entry.icon);
}
