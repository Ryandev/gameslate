import type { PinCategory } from '../catalogue/pin-categories-schema.js';
import type { GamePack } from '../pack/pack.js';
import type { GameManifest } from '../registry-schema.js';

/*
 * A pin whose `category` its pack doesn't declare in `catalogue.pinCategories` still draws and is
 * still offered, but the player gets no toggle for it, so a spoiler can't be hidden. The plugin
 * author must hear about it; a player's map must not break over it. So `mabel-plugin
 * validate` refuses registry pins like this, and an extraction writes extracted ones and reports
 * them (`extract-assets` exits 1).
 */

/** The pin categories a game declares: its pack's (a pack without `pinCategories` declares
 * none), or 'no pack' when no loaded pack is for the game. */
export type DeclaredPinCategories = readonly PinCategory[] | 'no pack';

export function declaredPinCategories(
    packs: readonly Pick<GamePack, 'id' | 'catalogue'>[],
    gameId: string,
): DeclaredPinCategories {
    const pack = packs.find(p => p.id === gameId);
    return pack ? (pack.catalogue.pinCategories ?? []) : 'no pack';
}

/**
 * One line per category that `locations`' pins name and the game doesn't declare, naming the
 * game, how many pins and the first.
 */
export function undeclaredPinCategories(
    gameId: string,
    locations: GameManifest['locations'],
    declared: DeclaredPinCategories,
): string[] {
    const known = new Set(declared === 'no pack' ? [] : declared.map(c => c.id));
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
    const why =
        declared === 'no pack'
            ? 'but no loaded pack is for this game to declare it'
            : "which the pack's catalogue.pinCategories doesn't declare";
    return [...found].map(
        ([category, { count, first }]) =>
            `${gameId}: ${count} pin${count === 1 ? '' : 's'} in category "${category}", ${why}, so the player can't hide them (first: ${first})`,
    );
}
