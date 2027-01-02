import { choicePlaces } from '../catalogue/actor-filters.js';
import type { Catalogue } from '../catalogue/catalogue.js';
import type { Condition } from '../condition.js';
import { guard } from '../guard.js';
import { findNextStep } from '../next-step.js';
import type { LocationMeta } from '../registry.js';
import { foldName } from '../names-matcher.js';
import { reachedAreas } from '../spoilers.js';
import { createEvaluationContext } from '../status.js';
import type { NamedSample } from './held-in-sample.js';
import { make, newGame, withStory, type Play } from './play-state.js';

/*
 * Sample states for the checks that take them (`labelsNamingUnseen`, `rowsNamingUnseen`), for a pack
 * with no saves to hand (TEMPLATE-40): the walkthrough played as Next shows it, one state for each step,
 * with the player in the step's place. A made-up state holds only what the steps ask for, so a thing
 * the game marks and no step asks about is unmet in all of them: real saves show more.
 */

/** The game's places by id, as its registry has them. */
export type StoryPlaces = Readonly<Record<string, Pick<LocationMeta, 'name' | 'reachedWhen'>>>;

/* What being in a place sets is one value (its flag, its bit); anything longer has other ways to hold. */
const readsOneValue = (mark: Condition): boolean => 'flag' in mark || 'bit' in mark;

const choicesOf = (cat: Catalogue) =>
    [cat.actorNotes?.reference, ...cat.reference].flatMap(list =>
        (list?.filters ?? []).flatMap(({ choices }) => choices),
    );

/**
 * The places as the walk reads them: one the registry has no `reachedWhen` for is told by its own choice,
 * the one that is its whole name, whose reveal says it was reached (QUEST-22). A choice for several
 * places says nothing of any one of them.
 */
function withChoices(cat: Catalogue, places: StoryPlaces): StoryPlaces {
    const choices = choicesOf(cat);
    const told = (name: string) => {
        const own = choices.find(
            ({ label, revealWhen }) => revealWhen && foldName(label) === foldName(name),
        );
        return own?.revealWhen;
    };
    return Object.fromEntries(
        Object.entries(places).map(([id, { name, reachedWhen }]) => [
            id,
            { name, reachedWhen: reachedWhen ?? told(name) },
        ]),
    );
}

/** What the game marks once the player is in a place: its `reachedWhen`, and the reveal of its own choice. */
function marksOf(cat: Catalogue, places: StoryPlaces, placeId: string): Condition[] {
    return [
        places[placeId]?.reachedWhen,
        ...choicesOf(cat)
            .filter(choice => choicePlaces(choice).includes(placeId))
            .map(({ revealWhen }) => revealWhen),
    ].flatMap(mark => (mark && readsOneValue(mark) ? [mark] : []));
}

/** The areas' names, apart: one a visited area has too is known (SPOILERS-86). */
function areasOf(places: StoryPlaces, been: ReadonlySet<string>) {
    const areaNames = Object.fromEntries(
        Object.entries(places).map(([id, { name }]) => [id, name]),
    );
    const visited = new Set(
        Object.entries(places).flatMap(([id, { name }]) => (been.has(id) ? [name] : [])),
    );
    const names = new Set(Object.values(places).map(({ name }) => name));
    return {
        areaNames,
        visitedAreas: [...visited],
        unvisitedAreas: [...names].filter(name => !visited.has(name)),
    };
}

/** One story played from a new game to its end. */
function samplesOfStory(
    input: Catalogue,
    given: StoryPlaces,
    story: Condition | undefined,
): NamedSample[] {
    const { cat, story: played } = withStory(input, story);
    const nameless = [...new Set(choicesOf(cat).flatMap(choicePlaces))].filter(id => !given[id]);
    guard(
        nameless.length === 0,
        () =>
            `choices stand for places with no name in \`places\`: ${nameless.map(id => `"${id}"`).join(', ')}; give their names, or no label can be held against a place not visited`,
    );
    const places = withChoices(cat, given);
    const state = newGame(cat);
    const play: Play = {
        walk: 'storySamples',
        state,
        missions: new Map(cat.missions.map(({ id, done }) => [id, done])),
    };
    if (played) make(played, true, play);
    if (!cat.walkthrough) return [{ name: 'a new game', state, ...areasOf(places, new Set()) }];
    const samples = new Map<string, NamedSample>();
    const been = new Set<string>();
    const { walkthrough } = cat;
    const nextNow = () => findNextStep(walkthrough, state, createEvaluationContext(cat, state));
    for (let next = nextNow(); next; next = nextNow()) {
        const { chapter, step } = next;
        guard(!samples.has(step.id), `step ${step.id} stays next: its done can't hold`);
        state.locationId = step.locationId ?? chapter.locationId ?? 'nowhere';
        been.add(state.locationId);
        for (const mark of marksOf(cat, places, state.locationId)) make(mark, true, play);
        const ctx = createEvaluationContext(cat, state);
        for (const id of reachedAreas(places, state, ctx)) been.add(id);
        samples.set(step.id, {
            name: `before ${step.id}`,
            state: structuredClone(state),
            ...areasOf(places, been),
        });
        /* a last fight the game never saves: nothing comes up after it */
        if (!step.done) break;
        make(step.done, true, play);
    }
    guard(
        samples.size > 0 || !walkthrough.chapters.length,
        'no step of the walkthrough is there: give the story to play',
    );
    return [...samples.values()];
}

/**
 * One state before each step of the walkthrough, named `before <step id>`; a pack with `variants` is
 * played once for each, whose id the name then starts with. `places` tells which areas are not visited.
 * `story` is what makes a story the one played, as `playAsNext` takes it (`{ variant: 'second' }`, or a
 * `{ ref }` to one of the catalogue's), held from the start; it takes the place of the variants' loop.
 * Throws when a step stays next, since nothing after it would be looked at, and when no step is there
 * at all (a walkthrough that waits for a story). A pack with no walkthrough gives one state, a new game's.
 */
export function storySamples(
    cat: Catalogue,
    places: StoryPlaces = {},
    story?: Condition,
): NamedSample[] {
    if (story || !cat.variants?.length) return samplesOfStory(cat, places, story);
    return cat.variants.flatMap(({ id }) =>
        samplesOfStory(cat, places, { variant: id }).map(sample => ({
            ...sample,
            name: `${id}, ${sample.name}`,
        })),
    );
}
