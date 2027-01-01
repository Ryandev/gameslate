import type { Catalogue } from '../catalogue/catalogue-schema.js';
import type { Condition, EvaluationContext } from '../condition.js';
import { belongsNow } from '../guide.js';
import { guard } from '../guard.js';
import {
    missionFacts,
    namesMatcher,
    referenceFacts,
    saveReadIn,
    spoilerView,
    unseenNames,
    type SpoilerFacts,
} from '../spoilers.js';
import { createEvaluationContext } from '../status.js';
import type { GameState } from '../types-schema.js';
import { make, newGame, withStory, type Play } from './play-state.js';

/*
 * For a plugin's own tests, never its `live.ts`: whether a Missions or Ref row can stay "Not seen yet"
 * for good (#1188). A row whose title is the name of a thing not held is drawn as "?" until that thing
 * is held, and a thing the play hands over or never holds keeps it so after everything is done. The
 * facts each row is read with are the pages' own (`missionFacts`, `referenceFacts`); the sdk holds the
 * rest, so there is one copy of the level's rules.
 *
 * Each row is judged in a play of its own: everything done and held, then the row's own reveals (its
 * section's and its own), its own `done` and the story made to hold on top. Reveals and dones of
 * different rows exclude each other (one flag, two values), so no one play can hold them all.
 * Area names aren't simulated (`unvisitedAreas` is empty): a row titled with a place not visited
 * reads "?" until it is, and is not flagged.
 */

const HOLDS: Condition = { all: [] };

/** The catalogue with every `revealWhen` holding: a name is unseen only if nothing could ever open it. */
function revealsHolding(cat: Catalogue): Catalogue {
    const copy = structuredClone(cat);
    const walk = (value: unknown): void => {
        if (typeof value !== 'object' || value === null) return;
        if ('revealWhen' in value)
            guard(Reflect.set(value, 'revealWhen', HOLDS), 'a revealWhen could not be set');
        for (const child of Object.values(value)) walk(child);
    };
    walk(copy);
    /* the play never walks the walkthrough (`playAsNext` does): a chapter's title is reached in real play */
    guard(Reflect.deleteProperty(copy, 'walkthrough'), 'the walkthrough could not be left out');
    return copy;
}

/** Plays everything: items held, then what each mission and Ref entry needs, which wins; the story last. */
function playEverything(cat: Catalogue, story: Condition | undefined): Play {
    const play: Play = {
        walk: 'unseenRows',
        state: newGame(cat),
        missions: new Map(cat.missions.map(m => [m.id, m.done])),
    };
    if (story) make(story, true, play);
    for (const item of cat.items) make({ has: item.id }, true, play);
    for (const m of cat.missions) make(m.done, true, play);
    for (const entry of cat.reference.flatMap(s => s.entries))
        if (entry.done) make(entry.done, true, play);
    /* a done that sets the variant must not leave another story's */
    if (story) make(story, true, play);
    return play;
}

interface Row {
    key: string;
    title: string;
    /** the `when`s that put it on the page */
    whens: Condition[];
    /** what makes it drawn or reached in a play of its own: section reveal, own reveal, own done */
    makes: Condition[];
    facts: (
        state: GameState,
        ctx: EvaluationContext,
    ) => Pick<SpoilerFacts, 'found' | 'safe' | 'kind'>;
}

const present = (c: Condition | undefined): Condition[] => (c ? [c] : []);

function rowsOf(cat: Catalogue): Row[] {
    const missions = cat.missions.map((m): Row => ({
        key: `mission ${m.id}`,
        title: m.title,
        whens: present(m.when),
        makes: [
            ...present(cat.missionSections?.find(s => s.section === m.section)?.revealWhen),
            ...present(m.revealWhen),
            m.done,
        ],
        facts: (state, ctx) => missionFacts(m, state, ctx),
    }));
    const entries = cat.reference.flatMap(section =>
        section.entries.map((e): Row => ({
            key: `reference ${section.id}/${e.id}`,
            title: e.title,
            whens: [...present(section.when), ...present(e.when)],
            makes: [...present(e.revealWhen), ...present(e.done)],
            facts: (state, ctx) => referenceFacts(e, state, ctx),
        })),
    );
    return [...missions, ...entries];
}

/** The stories to play: the one asked for, each declared variant, or one play with none. */
function storiesOf(input: Catalogue, story: Condition | undefined): (Condition | undefined)[] {
    if (story) return [story];
    return input.variants?.length ? input.variants.map(v => ({ variant: v.id })) : [undefined];
}

/**
 * The Missions and Ref rows still drawn "Not seen yet" at the strictest level with every item held
 * and every mission and Ref entry done, one line each: `mission <id>: "<title>" …` and
 * `reference <section>/<entry>: "<title>" …`. Empty when every row names itself or is drawn.
 *
 * Each row is judged with its own reveal holding, and in every story it belongs to (its `when`
 * met): a game with `variants` is played once for each, and a row is named only if it is unseen in
 * all of them. `story` is what makes a story the one played, as for `playAsNext`. It knows the rows
 * the catalogue holds; one a pack adds in code needs a test of its own.
 */
export function unseenRows(input: Catalogue, story?: Condition): string[] {
    const level = 'found';
    const tally = new Map<string, { title: string; belongs: number; unseen: number }>();
    for (const one of storiesOf(input, story)) {
        const { cat, story: played } = withStory(input, one);
        const base = playEverything(cat, played);
        const names = unseenNames({
            catalogue: revealsHolding(cat),
            state: base.state,
            ctx: createEvaluationContext(cat, base.state),
            level,
            isRevealed: () => false,
            unvisitedAreas: [],
        });
        const namesUnseen = namesMatcher(names);
        for (const row of rowsOf(cat)) {
            const play: Play = { ...base, state: structuredClone(base.state) };
            for (const c of row.makes) make(c, true, play);
            if (played) make(played, true, play);
            const { state } = play;
            const ctx = createEvaluationContext(cat, state);
            /* one left out by its `when` is not on the page in this story */
            if (!row.whens.every(w => belongsNow(w, state, ctx))) continue;
            const facts: SpoilerFacts = {
                ...row.facts(state, ctx),
                namesUnseen: namesUnseen(row.title),
                saveRead: saveReadIn(state),
            };
            const seen = tally.get(row.key) ?? { title: row.title, belongs: 0, unseen: 0 };
            seen.belongs += 1;
            if (spoilerView(level, facts) !== 'shown') seen.unseen += 1;
            tally.set(row.key, seen);
        }
    }
    return [...tally]
        .filter(([, t]) => t.unseen === t.belongs)
        .map(
            ([key, t]) =>
                `${key}: "${t.title}" still reads Not seen yet with everything done and held`,
        );
}
