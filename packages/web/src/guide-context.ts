import type { Catalogue, GameState, MapLandmark } from '@gameslate/sdk';
import type { LocationMap } from './nudge.js';
import { findPinOnMap } from './nudge.js';

/** What the Reference and Walkthrough widgets need from the app, so they stay generic. */
export interface GuideContext {
    /** the in-game icon for a catalogue item, when the player's extracted assets have it */
    iconFor: (itemId: string) => string | null;
    itemLabel: (itemId: string) => string;
    /** the pin on the map the player is on now; null when it's elsewhere or not built */
    pinHere: (pinId: string, locationId: string | undefined) => MapLandmark | null;
    routeTo: (lm: MapLandmark) => void;
    locationName: (locationId: string) => string | undefined;
    /** whether the player is in this location now */
    isHere: (locationId: string) => boolean;
    ask: (prompt: string) => void;
    /** the catalogue's item names, picked out in a line of guide text as a game's text box does */
    keyNames: readonly string[];
}

export interface GuideContextDeps {
    catalogue: Catalogue | undefined;
    gameId: string | null;
    localIcons: ReadonlySet<string>;
    gameState: GameState | null;
    locMap: LocationMap | undefined;
    locationNames: Readonly<Record<string, { name?: string } | undefined>> | undefined;
    routeTo: (lm: MapLandmark) => void;
    ask: (prompt: string) => void;
}

export function guideContext(deps: GuideContextDeps): GuideContext {
    const items = new Map((deps.catalogue?.items ?? []).map(i => [i.id, i]));
    return {
        iconFor: itemId => {
            const icon = items.get(itemId)?.icon;
            if (!icon || !deps.gameId || !deps.localIcons.has(icon)) return null;
            return `/local-assets/${deps.gameId}/icons/${icon}.webp`;
        },
        itemLabel: itemId => items.get(itemId)?.label ?? itemId,
        pinHere: (pinId, locationId) => {
            const here = deps.gameState?.locationId;
            if (!deps.locMap || (locationId !== undefined && locationId !== here)) return null;
            return findPinOnMap(deps.locMap, lm => lm.id === pinId)?.lm ?? null;
        },
        routeTo: deps.routeTo,
        locationName: id => deps.locationNames?.[id]?.name,
        isHere: id => deps.gameState?.locationId === id,
        ask: deps.ask,
        keyNames: (deps.catalogue?.items ?? []).map(i => i.label),
    };
}
