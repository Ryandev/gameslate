import type { Catalogue } from '../catalogue/catalogue.js';
import type { Condition, ConditionResult } from '../condition.js';
import { evaluate } from '../condition.js';
import {
    namesMatcher,
    referenceFound,
    saveReadIn,
    spoilerView,
    unseenNames,
    type SpoilerFacts,
} from '../spoilers.js';
import { createEvaluationContext, getMissionReach } from '../status.js';
import { make, newGame, withStory, type Play } from './play-state.js';

/*
 * For a plugin's own tests, never its `live.ts`: whether a Missions or Ref row can stay "Not seen yet"
 * for good (#1188). A row whose title is the name of a thing not held is drawn as "?" until that thing
 * is held, and a thing the play hands over or never holds keeps it so after everything is done. The
 * facts each row is read with are those of the Missions and Reference pages
 * (`packages/web/src/widgets/MissionList.tsx` `missionView`, `ReferenceSections.tsx` `entryView`);
 * the sdk holds the rest, so there is one copy of the level's rules.
 */

/** Plays everything: items held, then what each mission and Ref entry needs, which wins. */
function playEverything(cat: Catalogue, story: Condition | undefined): Play {
    const play: Play = {
        walk: 'unseenRows',
        state: newGame(cat),
        missions: new Map(cat.missions.map(m => [m.id, m.done])),
    };
    if (story) make(story, true, play);
    for (const item of cat.items) make({ has: item.id }, true, play);
    for (const s of cat.missionSections ?? []) if (s.revealWhen) make(s.revealWhen, true, play);
    for (const m of cat.missions) make(m.done, true, play);
    for (const entry of cat.reference.flatMap(s => s.entries))
        if (entry.done) make(entry.done, true, play);
    return play;
}

/**
 * The Missions and Ref rows still drawn "Not seen yet" at the strictest level with every item held
 * and every mission and Ref entry done, one line each: `mission <id>: "<title>" …` and
 * `reference <section>/<entry>: "<title>" …`. Empty when every row names itself or is drawn.
 *
 * `story` is what makes a story the one played, as for `playAsNext`. It knows the rows the catalogue
 * holds; one a pack adds in code needs a test of its own.
 */
export function unseenRows(input: Catalogue, story?: Condition): string[] {
    const { cat, story: played } = withStory(input, story);
    const { state } = playEverything(cat, played);
    const ctx = createEvaluationContext(cat, state);
    const level = 'found';
    const names = unseenNames({
        catalogue: cat,
        state,
        ctx,
        level,
        isRevealed: () => false,
        unvisitedAreas: [],
    });
    const namesUnseen = namesMatcher(names);
    const read = (
        found: ConditionResult | 'none',
        reveal: Condition | undefined,
        title: string,
    ) => {
        const facts: SpoilerFacts = {
            found,
            kind: 'title',
            namesUnseen: namesUnseen(title),
            saveRead: saveReadIn(state),
        };
        if (reveal) facts.safe = evaluate(reveal, state, ctx);
        return spoilerView(level, facts);
    };
    const said = (row: string, title: string) =>
        `${row}: "${title}" still reads Not seen yet with everything done and held`;
    const reachOf = (r: string): ConditionResult =>
        r === 'reached' ? 'met' : r === 'ahead' ? 'unmet' : 'unknown';
    const missions = cat.missions
        /* one left out by its `when` is not on the page */
        .filter(m => !m.when || evaluate(m.when, state, ctx) !== 'unmet')
        .filter(
            m => read(reachOf(getMissionReach(m, state, ctx)), m.revealWhen, m.title) !== 'shown',
        )
        .map(m => said(`mission ${m.id}`, m.title));
    const entries = cat.reference.flatMap(section =>
        section.entries
            .filter(e => read(referenceFound(e, state, ctx), e.revealWhen, e.title) !== 'shown')
            .map(e => said(`reference ${section.id}/${e.id}`, e.title)),
    );
    return [...missions, ...entries];
}
