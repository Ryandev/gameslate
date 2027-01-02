import {
    createEvaluationContext,
    findNextStep,
    spoilerKey,
    variantShuffling,
    walkthroughReach,
    type EvaluationContext,
    type GameManifest,
    type GameState,
    type NextGoal,
    type VariantShuffling,
    type MapLandmark,
    type PackData,
    type PlacedActor,
    type Walkthrough,
} from '@mabelguide/sdk';
import type { AppModel } from '../hooks/useAppModel.js';
import { buildSpoilerScope, type SpoilerScope } from '../spoilers/spoiler-scope.js';
import { guideView } from '../widgets/WalkthroughPassedOver.js';
import { exitPlaceOf } from './exitTap.js';
import { wayToPlace, type WayMaps } from './wayToPlace.js';
import type { NextNaming } from './route-words.js';

/*
 * Which pin of the Map is the goal Missions' NEXT card names (MAP-388 to MAP-393). It says no more
 * than NEXT does, so it asks the same things: the walkthrough's `findNextStep`, the run's
 * shuffling, and the level's view of the step (`guideView`, as the chapter list draws it).
 */

export interface NextPinAsk {
    walkthrough: Walkthrough | undefined;
    shuffling: VariantShuffling;
    state: GameState | null;
    ctx: EvaluationContext | null;
    scope: SpoilerScope;
    /** the place the Map shows: a step in another place is marked on that place's own map (MAP-391) */
    shownLocationId: string;
}

/**
 * `nextPinId` for the app's own pack, state and level, on the place its Map shows: the one asked
 * for (`viewed`, MAP-310) else the player's own.
 */
export function nextPinOfModel(
    m: Pick<AppModel, 'pack' | 'gameState' | 'spoilers'>,
    viewed: { locationId?: string } | null,
): string | null {
    return nextNamingOfModel(m, viewed)?.pinId ?? null;
}

/** `nextNaming` for the app's own pack, state and level, as `nextPinOfModel` asks it. */
export function nextNamingOfModel(
    m: Pick<AppModel, 'pack' | 'gameState'> & { spoilers: Pick<AppModel['spoilers'], 'scope'> },
    viewed: { locationId?: string } | null,
): NextNaming | null {
    const shownLocationId = viewed?.locationId ?? m.gameState?.locationId ?? '';
    const { pack, gameState } = m;
    return nextNaming({
        walkthrough: pack?.catalogue.walkthrough,
        shuffling: pack && gameState ? variantShuffling(gameState, pack.catalogue) : 'plain',
        state: gameState,
        ctx: pack && gameState ? createEvaluationContext(pack.catalogue, gameState) : null,
        scope: m.spoilers.scope,
        shownLocationId,
    });
}

/**
 * The id of the pin to mark, or null: NEXT shows nothing, the step is held back, has no pin, or
 * is in another place. Whether the pin is on the map, and whether its name shows, is the Map's.
 */
export function nextPinId(ask: NextPinAsk): string | null {
    return nextNaming(ask)?.pinId ?? null;
}

/**
 * The pin NEXT marks with the step's title, which Next's card shows at every level that names the
 * step (SPOILERS-66); null where `nextPinId` is.
 */
export function nextNaming(ask: NextPinAsk): NextNaming | null {
    const named = nextGoalStep(ask);
    if (!named) return null;
    const placeId = named.step.locationId ?? named.chapter.locationId;
    if (placeId !== undefined && placeId !== ask.shownLocationId) return null;
    return namingOf(named, ask.shownLocationId);
}

/** The pin and title of Next's step, with its place: the step's own, else `elsewhere`, the place a
 * step with none is read in (SPOILERS-75). */
function namingOf(
    named: NonNullable<ReturnType<typeof nextGoalStep>>,
    elsewhere: string | undefined,
): NextNaming | null {
    const { step, chapter } = named;
    if (step.pinId === undefined) return null;
    const placeId = step.locationId ?? chapter.locationId ?? elsewhere;
    return { pinId: step.pinId, title: step.title, ...(placeId === undefined ? {} : { placeId }) };
}

/**
 * `nextNaming` without the test of the place shown: Next's pin and step title wherever the step
 * is, for a route's words (SPOILERS-74). Null where `nextNaming` is, but for the place.
 */
export function nextNamingAnywhere(ask: NextPinAsk): NextNaming | null {
    const named = nextGoalStep(ask);
    return named ? namingOf(named, ask.state?.locationId) : null;
}

/** `nextNamingAnywhere` for the app's own pack, state and level. */
export function nextNamingAnywhereOfModel(
    m: Pick<AppModel, 'pack' | 'gameState' | 'spoilers'>,
): NextNaming | null {
    const { pack, gameState } = m;
    return nextNamingAnywhere({
        walkthrough: pack?.catalogue.walkthrough,
        shuffling: pack && gameState ? variantShuffling(gameState, pack.catalogue) : 'plain',
        state: gameState,
        ctx: pack && gameState ? createEvaluationContext(pack.catalogue, gameState) : null,
        scope: m.spoilers.scope,
        shownLocationId: '',
    });
}

/**
 * What Next names for the pin rules (MAP-440): the goal `{ locationId, pinId }` of the step NEXT
 * shows, asked as `nextPinId` asks and without the test of the place shown; null whenever NEXT
 * shows nothing, as the rules of MAP-425 want.
 */
export function nextGoal(ask: NextPinAsk): NextGoal | null {
    const named = nextGoalStep(ask);
    if (!named) return null;
    const { step, chapter } = named;
    const locationId = step.locationId ?? chapter.locationId;
    return step.pinId !== undefined && locationId !== undefined
        ? { locationId, pinId: step.pinId }
        : null;
}

/** The step NEXT shows when it has a pin and the level lets it be named, else null. */
function nextGoalStep(ask: NextPinAsk) {
    const { walkthrough, state, ctx, scope } = ask;
    if (!walkthrough || !state || !ctx || ask.shuffling !== 'plain') return null;
    const next = findNextStep(walkthrough, state, ctx);
    if (!next || next.step.pinId === undefined) return null;
    const { step } = next;
    const view = guideView(
        scope,
        {
            key: spoilerKey.step(step.id),
            found: walkthroughReach(walkthrough, state, ctx).step(step.id),
            revealWhen: step.revealWhen,
            title: step.title,
        },
        { state, ctx },
    );
    return view === 'shown' ? next : null;
}

/**
 * The live actor to carry the mark when the goal's own pin is left out for it (MAP-399): the one
 * named as the pin is that stands nearest to where the pin is; none when nobody of that name is on
 * the floor, and the pin keeps the mark itself.
 */
export function nextLiveActor(
    pin: MapLandmark,
    actors: readonly PlacedActor[],
): PlacedActor | undefined {
    const name = pin.label.trim().toLowerCase();
    const [px, py, pz] = pin.world;
    const away = (a: PlacedActor) => (a.x - px) ** 2 + (a.y - py) ** 2 + (a.z - pz) ** 2;
    return actors
        .filter(a => a.label.trim().toLowerCase() === name)
        .sort((a, b) => away(a) - away(b))[0];
}

/** The place the Map shows where it isn't the player's, and the one the visit began on, when exits led on from it. */
export interface PlaceShown {
    locationId: string;
    askedFor?: string | undefined;
}

/** The ways by exits from the player to the place shown and to Next's step, and the places on them, which
 * open and are named on the exits to them (MAP-658). None at "Only what I've found". */
function waysOf(
    scope: SpoilerScope,
    maps: WayMaps | null,
    { shown, next }: { shown: PlaceShown | undefined; next: string | undefined },
): { back: readonly string[]; next: readonly string[]; places: ReadonlySet<string> } {
    const wayTo = (to: string | undefined) =>
        maps && scope.level !== 'found' ? wayToPlace(maps, { from: scope.here, to }) : [];
    const back = wayTo(shown?.locationId);
    const toNext = wayTo(next);
    return { back, next: toNext, places: new Set([...back, ...toNext, ...wayTo(shown?.askedFor)]) };
}

/**
 * The spoiler scope with what NEXT names (MAP-440), asked with the scope's own level view of the
 * step, and the ways there and to the place shown (MAP-658). The goal is null where the pack or state is
 * not known or the Map's "Next mark" option is off; the ways don't depend on that option.
 */
export function withNextGoal(
    args: Omit<Parameters<typeof buildSpoilerScope>[0], 'catalogue'>,
    pack: Pick<PackData, 'catalogue'> | undefined,
    markNext: boolean,
    shown?: PlaceShown,
): SpoilerScope {
    const scope = buildSpoilerScope({ ...args, catalogue: pack?.catalogue });
    const { state, manifest } = args;
    const goal =
        pack && state
            ? nextGoal({
                  walkthrough: pack.catalogue.walkthrough,
                  shuffling: variantShuffling(state, pack.catalogue),
                  state,
                  ctx: createEvaluationContext(pack.catalogue, state),
                  scope,
                  shownLocationId: '',
              })
            : null;
    const marked = markNext ? goal : null;
    const maps = state && { manifest, state, pinRules: pack?.catalogue.pinRules ?? [] };
    const ways = waysOf(scope, maps, { shown, next: goal?.locationId });
    return {
        ...scope,
        nextGoal: marked,
        nextLeadsTo: placeNextLeadsTo(marked, manifest),
        wayBack: ways.back,
        wayToNext: markNext ? ways.next : [],
        onTheWay: ways.places,
        reachedName: id =>
            ways.places.has(id) ? manifest?.locations[id]?.name : scope.reachedName?.(id),
    };
}

/** Where the goal's own pin leads, when it is a way out (MAP-573). */
function placeNextLeadsTo(goal: NextGoal | null, manifest: GameManifest | null) {
    if (!goal?.locationId) return undefined;
    const floors = manifest?.locations[goal.locationId]?.map?.layers ?? [];
    const pin = floors.flatMap(l => l.landmarks).find(lm => lm.id === goal.pinId);
    return pin && exitPlaceOf(pin);
}
