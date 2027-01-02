import {
    createEvaluationContext,
    walkthroughNow,
    type Catalogue,
    type Condition,
    type GameState,
} from '@mabelguide/sdk';
import { playAsNext, unseenRows } from '@mabelguide/sdk/testing';
import { describe, expect, it } from 'vitest';
import plugin from './live.js';

/*
 * Steps that name a held-back thing on purpose, by pack: the step's id, and why ("the song it
 * teaches"). What the step hands the player (an item) needs no entry.
 */
const SAID_ON_PURPOSE: Record<string, Record<string, string>> = {};

/*
 * The Next card, the AI's facts and its question all say the next step's title, so that title may
 * name nothing else the pack still holds back (`playAsNext`, from the sdk, plays the walk).
 * `spoilerProblems` leaves out a title that shares the gated thing's reveal, and Next shows that
 * title early: two late bosses of Symphony of the Night, 2026-12-25. It knows only names the
 * catalogue gates. One gated on a pin or in a file your extractor writes (a boss, an enemy) needs a
 * test of your own, over the same walk.
 */

/*
 * The title screen's state knows nothing (a save isn't read there): a chapter or step picked by a
 * `when` (a story of a game with several) that holds in it would show every story at once. Soul
 * Reaver's listed all seven chapters (2026-12-31). This asks it of a state with nothing read; a reader
 * that gives the title screen a value (a zero it never cleared) needs a test of its own on the
 * reader's real title state, as `plugin/nothing-read.test.ts` of the game's repo has it.
 */
const TITLE: GameState = {
    phase: 'title',
    provenance: { source: 'ram', asOf: 0 },
    locationId: 'nowhere',
    position: null,
    /* no flag is set or cleared: none is read */
    flags: {},
    objectives: {},
};

/** The chapters and steps with a `when` that are there in the title screen's state, as `chapter` or `chapter/step`. */
export function namedAtTitle(catalogue: Catalogue): string[] {
    if (catalogue.walkthrough === undefined) return [];
    const ctx = createEvaluationContext(catalogue, TITLE);
    return walkthroughNow(catalogue.walkthrough, TITLE, ctx).chapters.flatMap(chapter => [
        ...(chapter.when === undefined ? [] : [chapter.id]),
        ...chapter.steps.filter(step => step.when !== undefined).map(s => `${chapter.id}/${s.id}`),
    ]);
}

describe('the title screen and the walkthrough', () => {
    const step = (id: string, when?: Condition) => ({
        id,
        title: id,
        text: 'Do it.',
        done: { flag: id },
        ...(when === undefined ? {} : { when }),
    });

    it('TEMPLATE-51: names a chapter or a step picked by a `when` that holds with nothing read, and no other', () => {
        const [first] = plugin.packs;
        if (!first) throw new Error('the plugin has no pack');
        const walkthrough = {
            chapters: [
                { id: 'plain', title: 'Plain', steps: [step('p1')] },
                { id: 'always', title: 'Always', when: { all: [] }, steps: [step('a1')] },
                { id: 'story', title: 'Story', when: { flag: 'story_two' }, steps: [step('s1')] },
                { id: 'mixed', title: 'Mixed', steps: [step('m1', { all: [] }), step('m2')] },
            ],
        };
        expect(namedAtTitle({ ...first.catalogue, walkthrough })).toEqual(['always', 'mixed/m1']);
    });
});

describe('playing a walkthrough as Next', () => {
    const [first] = plugin.packs;
    if (!first) throw new Error('the plugin has no pack');
    const met = { flag: 'met_warden' };
    const play = (title: string, done: Condition) =>
        playAsNext({
            ...first.catalogue,
            items: [{ id: 'lantern', label: 'Old Lantern', revealWhen: { flag: 'cave_seen' } }],
            missions: [],
            reference: [
                {
                    id: 'people',
                    title: 'People',
                    entries: [{ id: 'warden', title: 'Orrin, the warden', revealWhen: met }],
                },
            ],
            walkthrough: {
                chapters: [
                    {
                        id: 'c',
                        title: 'The cave',
                        steps: [
                            { id: 'enter', title: 'Go in', text: 'Go in.', done: { flag: 'in' } },
                            { id: 'then', title, text: 'Do it.', done },
                        ],
                    },
                ],
            },
        });

    it.each<[string, Condition, string[]]>([
        /* met by the very step that names him: still too early, as Next shows it before */
        ['Find Orrin', met, ['then: "Find Orrin" names reference warden']],
        ['Find the cell', met, []],
        ['Take the Old Lantern', { has: 'lantern' }, []],
        [
            'Light the Old Lantern',
            { flag: 'lit' },
            ['then: "Light the Old Lantern" names item lantern'],
        ],
        [
            'Meet Orrin again',
            { all: [met, { flag: 'in' }] },
            ['then: "Meet Orrin again" names reference warden'],
        ],
    ])('%s', (title, done, told) => {
        expect(play(title, done)).toEqual({ seen: ['enter', 'then'], told });
    });

    it('refuses a step nothing can finish', () => {
        expect(() => play('Wait', { all: [{ flag: 'x' }, { not: { flag: 'x' } }] })).toThrow(
            /then stays next/,
        );
    });
});

it.each(plugin.packs.map(p => [p.id, p.catalogue] as const))(
    '%s: what is next names nothing the pack still holds back',
    (id, catalogue) => {
        const { seen, told } = playAsNext(catalogue);
        expect(seen.length > 0).toBe(catalogue.walkthrough !== undefined);
        const onPurpose = Object.keys(SAID_ON_PURPOSE[id] ?? {});
        const stepOf = (line: string) => line.slice(0, line.indexOf(':'));
        expect(told.filter(t => !onPurpose.includes(stepOf(t)))).toEqual([]);
        /* an entry no step needs any more goes */
        expect(onPurpose.filter(s => !told.some(t => stepOf(t) === s))).toEqual([]);
    },
);

it.each(plugin.packs.map(p => [p.id, p.catalogue] as const))(
    "TEMPLATE-51: %s: the title screen's state names no chapter",
    (_id, catalogue) => {
        expect(namedAtTitle(catalogue)).toEqual([]);
    },
);

/*
 * With everything held and done, at the strictest spoiler level, no Missions or Ref row may still read
 * "Not seen yet": a row titled with the name of a thing not held stays "?" for good (`unseenRows`, from
 * the sdk, plays it and names the rows; Final Fantasy IX's side quests, 2026-12-30).
 */
it.each(plugin.packs.map(p => [p.id, p.catalogue] as const))(
    '%s: no row stays Not seen yet once everything is done',
    (_id, catalogue) => {
        expect(unseenRows(catalogue)).toEqual([]);
    },
);
