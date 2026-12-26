import {
    evaluate,
    goalPinVisible,
    namesMatcher,
    type GameManifest,
    type GameState,
    type MapLandmark,
    type MapLayer,
} from '@gameslate/sdk';
import { getLandmarkDoneState, isDonePlace } from './llm.js';
import { inLayer, pinSpoilerView } from '../spoilers/pinSpoilers.js';
import type { ReplyContext } from './reply-actions.js';

/* What the buttons under an AI reply may name: what the player lacks, and (SPOILERS-25) nothing
 * the game's spoiler level keeps back */

type SpoilerContext = Pick<ReplyContext, 'spoilers' | 'pack' | 'manifest' | 'manualDoneForGame'>;

/** Whether the map draws this pin of the layer by name at the level: a pin kept back (or in a cell
 * the level leaves out, MAP-99) is never a button. */
export function pinShownForReply(ctx: SpoilerContext, state: GameState) {
    const seen = {
        scope: ctx.spoilers,
        state,
        pinRules: ctx.pack?.catalogue.pinRules ?? [],
        manualDoneForGame: ctx.manualDoneForGame,
        pinCategories: ctx.pack?.catalogue.pinCategories,
    };
    return (lm: MapLandmark, layer: MapLayer) =>
        pinSpoilerView(lm, state.locationId, inLayer(seen, layer)) === 'shown';
}

/** Whether a pin is done and no place to go back to (MAP-63): a reply names no button for it. */
export function isSpent(ctx: SpoilerContext, state: GameState) {
    const rules = ctx.pack?.catalogue.pinRules ?? [];
    const categories = ctx.pack?.catalogue.pinCategories;
    return (lm: MapLandmark) => {
        const done = getLandmarkDoneState(lm, state, ctx.manualDoneForGame, rules);
        return done.done && !isDonePlace(lm, done, categories);
    };
}

/** Whether a follow-up's text names something unseen, or a pin this map keeps back. */
export function replyNamesKept(ctx: SpoilerContext, state: GameState): (text: string) => boolean {
    const shown = pinShownForReply(ctx, state);
    const kept =
        ctx.spoilers.level === 'all'
            ? []
            : (ctx.manifest?.locations[state.locationId]?.map?.layers ?? []).flatMap(layer =>
                  layer.landmarks
                      /* MAP-441: a goal pin Next does not name is no name of the Map to keep back */
                      .filter(lm => goalPinVisible(lm, ctx.spoilers.nextGoal) && !shown(lm, layer))
                      /* both names: a model that knows the registry's name is scrubbed too */
                      .flatMap(lm => (lm.ownLabel ? [lm.label, lm.ownLabel] : [lm.label])),
              );
    const keptPins = namesMatcher(kept);
    return text => ctx.spoilers.namesUnseen(text) || keptPins(text);
}

/* Items the reply names that the player lacks: none while the inventory, or the item, isn't read */
export function namedItemsLacking(manifest: GameManifest, state: GameState, reply: string) {
    const named = (name: string) => name.length >= 4 && reply.includes(name.toLowerCase());
    return Object.entries(manifest.items).flatMap(([id, it]) =>
        evaluate({ has: id }, state) === 'unmet' && named(it.name) ? [it] : [],
    );
}
