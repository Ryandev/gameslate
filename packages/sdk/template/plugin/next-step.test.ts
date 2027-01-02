import fs from 'node:fs';
import path from 'node:path';
import { GameManifestSchema, type Condition } from '@mabelguide/sdk';
import { labelsNamingUnseen, playAsNext, storySamples, unseenRows } from '@mabelguide/sdk/testing';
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

/*
 * Places a pack's choices stand for that its committed registry has no name for (the towns of a map
 * built on the player's PC), by pack id: the place's id and its name, as the registry would have it.
 * Without a name the check has no place to hold a label against, and refuses the pack. A town a label names
 * that no choice stands for (a choice with no place id: "Kalm to Junon") goes here too, with a `reachedWhen`
 * saying when it is visited; without one it counts as not visited in every state.
 */
const PLACES_GIVEN: Record<string, Record<string, { name: string; reachedWhen?: Condition }>> = {};

/*
 * The story a pack's walkthrough waits for, by pack id: a variant (`{ variant: 'second' }`) or a `{ ref }` to
 * one of the catalogue's, as `playAsNext` takes it. A pack whose steps all wait for one (Pikmin) gives no state
 * without it and is refused. A pack with no entry is played as it is.
 */
const STORY: Record<string, Condition> = {};

/*
 * Names a choice or a tab may say from the start, by pack id: the name, and why ("the manual's first
 * page names it"). Each one is a reviewed exception, never a way to quiet the check.
 */
const ALLOWED_NAMES: Record<string, Record<string, string>> = {};

/** The game's places, where its registry is committed: none for maps built on the player's PC. */
function placesOf(id: string) {
    const file = path.join(import.meta.dirname, 'registry/games', id, 'manifest.json');
    const committed = fs.existsSync(file)
        ? GameManifestSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).locations
        : {};
    return { ...committed, ...PLACES_GIVEN[id] };
}

/*
 * A choice above a list in Ref ("Arl to Besk", over the enemies) and a tab of Ref are drawn as the pack
 * wrote them, at every spoiler level, so none may name a town or a person before the story does. Ask
 * it of your real saves too, with the places they have not visited: the steps played here set only
 * what they ask for. A name the manual or the opening gives goes in `allowedNames`.
 */
it.each(plugin.packs.map(p => [p.id, p.catalogue] as const))(
    '%s: no choice above a list, and no tab of Ref, names what is still to come',
    (id, catalogue) => {
        const samples = storySamples(catalogue, placesOf(id), STORY[id]);
        expect(samples.length).toBeGreaterThan(0);
        const allowedNames = Object.keys(ALLOWED_NAMES[id] ?? {});
        const found = labelsNamingUnseen(catalogue, samples, { allowedNames });
        /* a choice that stands for no place is held against the names the pack has, not against a town nobody named */
        if (found.unplaced.length)
            console.warn(
                `${id}: ${found.unplaced.length} choices stand for no place, so a town they name is not judged unless PLACES_GIVEN lists it: ${found.unplaced.join('; ')}`,
            );
        expect(found.problems).toEqual([]);
    },
);
