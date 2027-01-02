import type { Catalogue } from '../catalogue/catalogue.js';
import { resolveNamedConditions } from '../catalogue/resolve-named-conditions.js';
import type { EvaluationContext } from '../condition.js';
import { foldName, foldQuotes, namesMatcher } from '../names-matcher.js';
import { entryName, nameLists, type SpoilerLevel } from '../spoilers.js';
import { createEvaluationContext } from '../status.js';
import type { GameState } from '../types.js';

/*
 * One state of a game, and the names the level holds back in it, for the checks beside this file that
 * hold what the screen draws against them. The hiding is the pages' own (`nameLists`), so there is
 * one copy of the level's rules.
 */

export interface NamedSample {
    /** what the state is, for the lines */
    name: string;
    state: GameState;
    /** the names of the areas this state has not visited (the sdk cannot know them from the catalogue) */
    unvisitedAreas?: readonly string[];
    /** the names of those it has: a held-back name inside a longer one of them counts for nothing (SPOILERS-87) */
    visitedAreas?: readonly string[];
    /** the names of the game's places by id, for a choice that stands for one: its own area's name is no leak (TEMPLATE-56) */
    areaNames?: Readonly<Record<string, string>>;
}

export interface SampleLook {
    problems: string[];
    /** how many things the sample draws */
    drawn: number;
}

export interface SampleLooks extends SampleLook {
    /** what was looked at, in a sentence, for a test's output: it says when that was nothing */
    said: string;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Looks at each sample in turn, with the catalogue's `{ ref }`s written out as the app reads them. */
export function lookAtSamples<S>(
    input: Catalogue,
    samples: readonly S[],
    what: { one: string; many: string; look: (cat: Catalogue, sample: S) => SampleLook },
): SampleLooks {
    const cat = resolveNamedConditions(input);
    const looks = samples.map(sample => what.look(cat, sample));
    const drawn = looks.reduce((total, look) => total + look.drawn, 0);
    const states = plural(samples.length, 'state', 'states');
    return {
        problems: looks.flatMap(look => look.problems),
        drawn,
        said:
            drawn === 0
                ? `looked at ${states} and found no ${what.one} in them`
                : `looked at ${plural(drawn, what.one, what.many)} in ${states}`,
    };
}

export interface HeldInSample {
    ctx: EvaluationContext;
    /** the held-back name a text says in this state, if it says one; `excused` are names (as `foldName` folds them)
     * the text may say, being its own */
    heldNameIn: (text: string, excused?: ReadonlySet<string>) => string | undefined;
}

export interface HeldOptions {
    /** names that may be said though the state holds them back */
    allowed?: ReadonlySet<string>;
    /** a Ref entry is known by its title before the comma too ("Orrin, the twin"), as a label says it */
    shortNames?: boolean;
}

export function heldInSample(
    cat: Catalogue,
    sample: NamedSample,
    level: SpoilerLevel,
    { allowed = new Set(), shortNames = false }: HeldOptions = {},
): HeldInSample {
    const { state, unvisitedAreas = [], visitedAreas = [] } = sample;
    const ctx = createEvaluationContext(cat, state);
    const lists = nameLists({
        catalogue: cat,
        state,
        ctx,
        level,
        isRevealed: () => false,
        unvisitedAreas,
        visitedAreas,
    });
    const titles = new Set(
        shortNames ? cat.reference.flatMap(({ entries }) => entries.map(({ title }) => title)) : [],
    );
    const withShort = (names: readonly string[]) =>
        names.flatMap(name => (titles.has(name) ? [name, entryName(name)] : [name]));
    const shown = withShort(lists.shown);
    /* a chapter or entry that shares a visited area's name is that area: known (The Wind Waker's Tower of the Gods) */
    const been = new Set(visitedAreas.map(foldName));
    const held = withShort(lists.held)
        .filter(name => !allowed.has(name) && !been.has(foldName(name)))
        .map(name => ({ name, folded: foldName(name) }));
    return {
        ctx,
        heldNameIn: (text, excused) => {
            /* a matcher for each name is slow to build, so only for those the text may hold */
            const said = foldQuotes(text).toLowerCase();
            return held
                .filter(({ folded }) => said.includes(folded) && !excused?.has(folded))
                .find(({ name }) => namesMatcher([name], shown)(text))?.name;
        },
    };
}
