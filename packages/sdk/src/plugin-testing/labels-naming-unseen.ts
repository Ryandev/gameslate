import {
    choicePlaces,
    type ActorFilter,
    type ActorFilterChoice,
} from '../catalogue/actor-filters.js';
import type { Catalogue } from '../catalogue/catalogue.js';
import { evaluate, type Condition, type EvaluationContext } from '../condition.js';
import { belongsNow, referenceNow } from '../guide.js';
import { foldName } from '../names-matcher.js';
import { listedManualSections, manualSectionRevealed } from '../ref-manual.js';
import { DEFAULT_SPOILER_LEVEL, entryName, type SpoilerLevel } from '../spoilers.js';
import type { GameState } from '../types.js';
import {
    heldInSample,
    lookAtSamples,
    type NamedSample,
    type SampleLook,
} from './held-in-sample.js';

/*
 * For a plugin's own tests, never its `live.ts` (TEMPLATE-39): a choice above a list in Ref ("Costa del
 * Sol to Rocket Town", over the enemies) and a tab of Ref are drawn with their label just as the pack
 * wrote it, by their own `revealWhen` alone. The app holds back a tip, a step or a title that names
 * something unseen, and never these, so such a label tells a town or a person before the story does.
 * The sister of `rowsNamingUnseen`, over the same samples.
 */

export interface LabelsNamingUnseen {
    /** a line for each drawn label that names something still held back in its state */
    problems: string[];
    /** the drawn labels looked at */
    labels: number;
    /** each drawn choice that stands for no place (`choice <list>/<filter>/<choice> "<label>"`), once: a town it
     * names can be held against only if the places give it (TEMPLATE-58) */
    unplaced: string[];
    /** what was looked at, in a sentence, for a test's output */
    said: string;
}

export interface LabelsNamingUnseenOptions {
    /** the level the names are judged at: the default one a new player has */
    level?: SpoilerLevel;
    /** names a label may say from the start: those the game's manual or its opening gives */
    allowedNames?: readonly string[];
}

interface DrawnLabel {
    /** where it stands: `choice <list>/<filter>/<choice>` or `tab <section>` */
    where: string;
    label: string;
    /** the names its own area or page may say (as `foldName` folds them): the places its `revealWhen` opens
     * at, and a tab's own heading */
    own: ReadonlySet<string>;
    /** a choice that stands for no place */
    unplaced: boolean;
}

/* the places a condition opens at: `{ at }` anywhere inside it, a `not` left aside (it names where it is not) */
function opensAt(condition: Condition | undefined): string[] {
    if (!condition) return [];
    if ('at' in condition) return [condition.at];
    if ('all' in condition) return condition.all.flatMap(opensAt);
    if ('any' in condition) return condition.any.flatMap(opensAt);
    return [];
}

/* a row of choices that is about places: one of its choices stands for a place, or it is called for them ("Area").
 * A row of kinds ("Bosses") has no place to stand for, and is not told as one that lacks them. */
const PLACE_WORDS =
    /\b(area|areas|place|places|where|location|locations|region|zone|stage|level|world)\b/i;
const isOfPlaces = ({ id, label, choices }: ActorFilter): boolean =>
    choices.some(choice => choicePlaces(choice).length > 0) ||
    PLACE_WORDS.test(id) ||
    PLACE_WORDS.test(label);

/* The names of the places a choice opens at, folded: its own area, whose name it may say (TEMPLATE-56). Only a place its
 * `revealWhen` opens at (`{ at }`) counts: the choice is offered only once the player has been there, so it is reached
 * by construction. A place the choice merely stands for (`locationId`, `locationIds`) does not: a label shown before its
 * area is reached still tells the player the area, and once the sample has been there its name is no held name at all
 * (SPOILERS-86), so nothing is left to excuse. */
function ownNames(
    { revealWhen }: Pick<ActorFilterChoice, 'revealWhen'>,
    { areaNames = {} }: NamedSample,
): ReadonlySet<string> {
    return new Set(
        opensAt(revealWhen).flatMap(place =>
            Object.hasOwn(areaNames, place) ? [foldName(areaNames[place] ?? '')] : [],
        ),
    );
}

/* The choices the app offers (`offeredChoices`): unmet and unknown both hold one back. */
function drawnChoices(cat: Catalogue, sample: NamedSample, ctx: EvaluationContext): DrawnLabel[] {
    const { state } = sample;
    const enemies = cat.actorNotes?.reference;
    const lists = [
        ...(enemies ? [enemies] : []),
        ...cat.reference.filter(section => belongsNow(section.when, state, ctx)),
    ];
    return lists.flatMap(({ id, filters = [] }) =>
        filters.flatMap(filter => {
            const ofPlaces = isOfPlaces(filter);
            return filter.choices
                .filter(
                    ({ revealWhen }) => !revealWhen || evaluate(revealWhen, state, ctx) === 'met',
                )
                .map(choice => ({
                    where: `choice ${id}/${filter.id}/${choice.id}`,
                    label: choice.label,
                    own: ownNames(choice, sample),
                    unplaced: ofPlaces && choicePlaces(choice).length === 0,
                }));
        }),
    );
}

/* A tab's own title as a held name, when the name is only a heading (a section of the missions): the page and its
 * heading are one topic. A title of a thing (a Ref entry, an item, a mission, a chapter) is never excused. */
function headingsOf(cat: Catalogue, title: string): ReadonlySet<string> {
    const things = new Set(
        [
            ...cat.items.map(item => item.label),
            ...cat.missions.map(mission => mission.title),
            ...cat.reference.flatMap(({ entries }) =>
                entries.flatMap(entry => [entry.title, entryName(entry.title)]),
            ),
            ...(cat.walkthrough?.chapters.map(chapter => chapter.title) ?? []),
        ].map(foldName),
    );
    return things.has(foldName(title)) ? new Set() : new Set([foldName(title)]);
}

/* The tabs the bar lists. How many enemies the file holds isn't known here, so their tab counts as there. */
function drawnTabs(cat: Catalogue, state: GameState, ctx: EvaluationContext): DrawnLabel[] {
    const drawn = new Set(
        referenceNow(cat.reference, state, ctx).flatMap(({ entries }) => entries),
    );
    return listedManualSections(cat.manual, cat.reference, {
        shown: entry => drawn.has(entry),
        actorCount: 1,
        whenHolds: when => belongsNow(when, state, ctx),
    })
        .filter(section =>
            manualSectionRevealed(section, {
                result: section.revealWhen ? evaluate(section.revealWhen, state, ctx) : 'unknown',
                showsAll: false,
            }),
        )
        .map(section => ({
            where: `tab ${section.id}`,
            label: section.title,
            own: headingsOf(cat, section.title),
            unplaced: false,
        }));
}

function lookAt(
    cat: Catalogue,
    sample: NamedSample,
    level: SpoilerLevel,
    allowed: ReadonlySet<string>,
): SampleLook & { unplaced: string[] } {
    const { name, state } = sample;
    const { ctx, heldNameIn } = heldInSample(cat, sample, level, { allowed, shortNames: true });
    const drawn = [...drawnChoices(cat, sample, ctx), ...drawnTabs(cat, state, ctx)];
    const problems = drawn.flatMap(({ where, label, own }) => {
        const named = heldNameIn(label, own);
        return named === undefined
            ? []
            : [`${name}: ${where} "${label}" names "${named}", which is held back in this state`];
    });
    const unplaced = drawn
        .filter(choice => choice.unplaced)
        .map(({ where, label }) => `${where} "${label}"`);
    return { problems, drawn: drawn.length, unplaced };
}

/**
 * Each sample's drawn choices and tabs held against what its own state hides. Empty `problems` is not
 * a pass on its own: read `said`, which names a run that found no drawn label.
 */
export function labelsNamingUnseen(
    cat: Catalogue,
    samples: readonly NamedSample[],
    options: LabelsNamingUnseenOptions = {},
): LabelsNamingUnseen {
    const level = options.level ?? DEFAULT_SPOILER_LEVEL;
    const allowed = new Set(options.allowedNames);
    const unplaced = new Set<string>();
    const {
        problems,
        drawn: labels,
        said,
    } = lookAtSamples(cat, samples, {
        one: 'drawn choice or tab',
        many: 'drawn choices and tabs',
        look: (resolved, sample) => {
            const look = lookAt(resolved, sample, level, allowed);
            for (const line of look.unplaced) unplaced.add(line);
            return look;
        },
    });
    return { problems, labels, unplaced: [...unplaced], said };
}
