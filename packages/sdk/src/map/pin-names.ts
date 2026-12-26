import type { PinRule } from '../catalogue/catalogue.js';
import { evaluate } from '../condition.js';
import { effectiveLandmarkKind, type GameManifest, type MapLandmark } from '../registry.js';
import type { GameState } from '../types.js';
import { pinRuleMatchesAt, type PinRef } from './pins.js';

/** What a pin is shown as (MAP-432): the rule's `label`, and whether its `context` goes too. */
export interface PinDisplay {
    label: string;
    dropContext: boolean;
}

/**
 * The one place a pin's shown name is worked out: the first rule, in order, that matches the pin
 * and gives a `label` whose `labelWhen` is `met`. Anything else (not met, unknown, no state) is
 * undefined, and the pin keeps its own name and context. Rules match on the pin's own name.
 */
export function pinDisplay(
    pin: PinRef,
    rules: readonly PinRule[],
    locationId: string,
    state: GameState | null,
): PinDisplay | undefined {
    if (!state) return undefined;
    const rule = rules.find(
        r =>
            r.label !== undefined &&
            r.labelWhen !== undefined &&
            pinRuleMatchesAt(r, pin, locationId) &&
            evaluate(r.labelWhen, state) === 'met',
    );
    return rule?.label === undefined
        ? undefined
        : { label: rule.label, dropContext: rule.dropContext === true };
}

/* `links` labels stay: they say how pins relate ("Opens", "Opened by"), not what a chest holds */
function namedPin(lm: MapLandmark, shown: PinDisplay): MapLandmark {
    const { context, holds, holdsRevealWhen, ...rest } = lm;
    const kept = shown.dropContext ? {} : { context, holds, holdsRevealWhen };
    return {
        ...rest,
        label: shown.label,
        ownLabel: lm.ownLabel ?? lm.label,
        ...(kept.context === undefined ? {} : { context: kept.context }),
        ...(kept.holds === undefined ? {} : { holds: kept.holds }),
        ...(kept.holdsRevealWhen === undefined ? {} : { holdsRevealWhen: kept.holdsRevealWhen }),
    };
}

/** Whether `named` already says what `shown` would make of `lm` (naming it again changes nothing). */
const alreadyShown = (lm: MapLandmark, shown: PinDisplay): boolean =>
    lm.label === shown.label &&
    lm.ownLabel !== undefined &&
    !(shown.dropContext && (lm.context || lm.holds));

/**
 * The manifest with every pin shown by `pinDisplay` (MAP-434), worked out when it is read so a map
 * players already built is renamed too. A pin no rule renames is the same object, a layer, place
 * and manifest with none is returned as it came.
 */
export function namePins(
    manifest: GameManifest,
    rules: readonly PinRule[],
    state: GameState | null,
): GameManifest {
    if (!state || !rules.some(r => r.label !== undefined)) return manifest;
    let changed = false;
    const locations = Object.fromEntries(
        Object.entries(manifest.locations).map(([id, loc]) => {
            const map = loc.map;
            if (!map) return [id, loc];
            let placeChanged = false;
            const layers = map.layers.map(layer => {
                let layerChanged = false;
                const landmarks = layer.landmarks.map(lm => {
                    const shown = pinDisplay(
                        { ...lm, kind: effectiveLandmarkKind(lm) },
                        rules,
                        id,
                        state,
                    );
                    if (!shown || alreadyShown(lm, shown)) return lm;
                    layerChanged = true;
                    return namedPin(lm, shown);
                });
                placeChanged ||= layerChanged;
                return layerChanged ? { ...layer, landmarks } : layer;
            });
            if (!placeChanged) return [id, loc];
            changed = true;
            return [id, { ...loc, map: { ...map, layers } }];
        }),
    );
    return changed ? { ...manifest, locations } : manifest;
}
