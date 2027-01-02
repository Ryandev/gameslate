import type { Catalogue } from '../catalogue/catalogue.js';
import { evaluate, type EvaluationContext } from '../condition.js';
import { belongsNow, referenceNow } from '../guide.js';
import { listedManualSections, manualSectionRevealed } from '../ref-manual.js';
import { DEFAULT_SPOILER_LEVEL, type SpoilerLevel } from '../spoilers.js';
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
}

/* The choices the app offers (`offeredChoices`): unmet and unknown both hold one back. */
function drawnChoices(cat: Catalogue, state: GameState, ctx: EvaluationContext): DrawnLabel[] {
    const enemies = cat.actorNotes?.reference;
    const lists = [
        ...(enemies ? [enemies] : []),
        ...cat.reference.filter(section => belongsNow(section.when, state, ctx)),
    ];
    return lists.flatMap(({ id, filters = [] }) =>
        filters.flatMap(filter =>
            filter.choices
                .filter(
                    ({ revealWhen }) => !revealWhen || evaluate(revealWhen, state, ctx) === 'met',
                )
                .map(choice => ({
                    where: `choice ${id}/${filter.id}/${choice.id}`,
                    label: choice.label,
                })),
        ),
    );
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
        .map(section => ({ where: `tab ${section.id}`, label: section.title }));
}

function lookAt(
    cat: Catalogue,
    sample: NamedSample,
    level: SpoilerLevel,
    allowed: ReadonlySet<string>,
): SampleLook {
    const { name, state } = sample;
    const { ctx, heldNameIn } = heldInSample(cat, sample, level, { allowed, shortNames: true });
    const drawn = [...drawnChoices(cat, state, ctx), ...drawnTabs(cat, state, ctx)];
    const problems = drawn.flatMap(({ where, label }) => {
        const named = heldNameIn(label);
        return named === undefined
            ? []
            : [`${name}: ${where} "${label}" names "${named}", which is held back in this state`];
    });
    return { problems, drawn: drawn.length };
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
    const {
        problems,
        drawn: labels,
        said,
    } = lookAtSamples(cat, samples, {
        one: 'drawn choice or tab',
        many: 'drawn choices and tabs',
        look: (resolved, sample) => lookAt(resolved, sample, level, allowed),
    });
    return { problems, labels, said };
}
