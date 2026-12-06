import type { PinCategory } from './catalogue.js';
import type { GameManifest } from './registry.js';

/*
 * A pin whose `category` its pack doesn't declare in `catalogue.pinCategories` still draws and is
 * still offered, but the player gets no toggle for it, so a spoiler can't be hidden. The plugin
 * author must hear about it; a player's map must not break over it. So `gameslate-plugin
 * validate` refuses registry pins like this, and an extraction writes extracted ones and reports
 * them (`extract-assets` exits 1).
 */

/**
 * One line per category that `locations`' pins name and the game's `catalogue.pinCategories`
 * (absent when the pack declares none) doesn't, naming the game, how many pins and the first.
 */
export function undeclaredPinCategories(
    gameId: string,
    locations: GameManifest['locations'],
    pinCategories: readonly Pick<PinCategory, 'id'>[] | undefined,
): string[] {
    const known = new Set(pinCategories?.map(c => c.id));
    const found = new Map<string, { count: number; first: string }>();
    for (const [locationId, location] of Object.entries(locations)) {
        for (const layer of location.map?.layers ?? []) {
            for (const pin of layer.landmarks) {
                if (pin.category === undefined || known.has(pin.category)) continue;
                const seen = found.get(pin.category);
                if (seen) seen.count++;
                else
                    found.set(pin.category, {
                        count: 1,
                        first: `"${pin.label}" (${pin.id}) in ${locationId}/${layer.id}`,
                    });
            }
        }
    }
    return [...found].map(
        ([category, { count, first }]) =>
            `${gameId}: ${count} pin${count === 1 ? '' : 's'} in category "${category}", which the pack's catalogue.pinCategories doesn't declare, so the player can't hide them (first: ${first})`,
    );
}
