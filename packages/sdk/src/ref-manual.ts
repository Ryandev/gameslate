import { z } from 'zod';
import { CatalogueIdSchema as Id } from './catalogue/id.js';
import { PackConditionSchema, type Condition, type ConditionResult } from './condition.js';
import type { ReferenceEntry, ReferenceSection } from './guide.js';
import { entryPad } from './ref-pad.js';
import { PadIdSchema } from './pads/index.js';

/*
 * Ref as a living game manual (docs/specs/ref-manual.md, #540): the pack lists its sections and
 * their order, each one a layout KIND the core knows how to draw. The content stays in the
 * catalogue's Reference sections (`ref` names one); the core knows no game's names. The drawing
 * is the web's.
 */

export const MANUAL_KINDS = [
    'story',
    'people',
    'controls',
    'onScreen',
    'items',
    'moves',
    'bestiary',
    'obstacles',
] as const;
export const ManualKindSchema = z.enum(MANUAL_KINDS);
export type ManualKind = z.infer<typeof ManualKindSchema>;

/** The most sections (the bar must fit a phone's swipe), the longest bar label, the most
 * callouts on one picture (REFMAN-02, REFMAN-10, REFMAN-14). */
export const MANUAL_SECTIONS_MAX = 16;
export const MANUAL_TITLE_MAX = 24;
export const MANUAL_CALLOUTS_MAX = 12;

/** What a section's Totals line counts: only what is found, or "of all" there are (REFMAN-17). */
export const ManualTotalsSchema = z.enum(['found', 'ofAll']);

const IconId = z.string().min(1).max(64);

/** The nearest two callouts may be, as a share of the picture's width and height (REFMAN-10). */
export const CALLOUT_MIN_GAP = 0.05;

const Unit = z.number().min(0).max(1);

/** No two of the places are closer than `CALLOUT_MIN_GAP`. */
const apart = (places: readonly (readonly [number, number])[]): boolean =>
    places.every((a, i) =>
        places.every((b, j) => i >= j || Math.hypot(a[0] - b[0], a[1] - b[1]) >= CALLOUT_MIN_GAP),
    );

/** One note on the game's display. Its number is its place in the list and the core draws it at
 * `at` (REFMAN-10): the pack paints no number into the picture. */
export const ManualCalloutSchema = z
    .object({
        label: z.string().min(1).max(40),
        text: z.string().min(1),
        /** where on the picture: [x, y], 0 to 1 from the top left; none is a note that points at
         * nothing, listed under the picture with no number */
        at: z.tuple([Unit, Unit]).optional(),
        icon: IconId.optional(),
    })
    .strict();
export type ManualCallout = z.infer<typeof ManualCalloutSchema>;

const base = {
    /** unique among the manual's sections; the bar's entry and the page's address */
    id: Id,
    /** the bar's label */
    title: z.string().min(1).max(MANUAL_TITLE_MAX),
    /** the section is listed only while this holds (as a Reference section's `when`) */
    when: PackConditionSchema.optional(),
    /** the section is left out until this holds, unless the spoiler level shows everything; unknown
     * counts as unmet, as a title can be a spoiler (REFMAN-46) */
    revealWhen: PackConditionSchema.optional(),
    /** Totals: `found` says "13 found" and never how many there are; `ofAll` says "13 of 28".
     * Absent: `found` (REFMAN-17) */
    totals: ManualTotalsSchema.optional(),
};
/** the Reference section the page's entries come from (REFMAN-06) */
const Ref = Id;

const ManualSectionBase = z.discriminatedUnion('kind', [
    z
        .object({
            ...base,
            kind: z.literal('story'),
            ref: Ref,
            /** a second Reference section: "The story so far", its entries gated by `when` so it
             * grows as the save does (REFMAN-07) */
            soFar: Ref.optional(),
        })
        .strict(),
    z.object({ ...base, kind: z.literal('people'), ref: Ref }).strict(),
    z
        .object({
            ...base,
            kind: z.literal('controls'),
            ref: Ref,
            /** the pad when neither the Reference section nor its entries name one */
            pad: PadIdSchema.optional(),
        })
        .strict(),
    z
        .object({
            ...base,
            kind: z.literal('onScreen'),
            /** the pack's own drawing of the game's display, by asset id (never game art) */
            picture: IconId,
            callouts: z
                .array(ManualCalloutSchema)
                .min(1)
                .max(MANUAL_CALLOUTS_MAX)
                .refine(
                    cs => apart(cs.flatMap(c => (c.at ? [c.at] : []))),
                    'two callouts on one spot',
                ),
        })
        .strict(),
    z.object({ ...base, kind: z.literal('items'), ref: Ref }).strict(),
    z.object({ ...base, kind: z.literal('moves'), ref: Ref }).strict(),
    /** `ref` is the id of `actorNotes.reference`: the enemy grid of #533 */
    z.object({ ...base, kind: z.literal('bestiary'), ref: Ref }).strict(),
    z.object({ ...base, kind: z.literal('obstacles'), ref: Ref }).strict(),
]);
export type ManualSection = z.infer<typeof ManualSectionBase>;
export const ManualSectionSchema = ManualSectionBase;

export const ManualSchema = z
    .object({
        /** the game's logo: an icon id. Checked but no longer drawn: the page's top bar has it (REFMAN-21) */
        logo: IconId.optional(),
        /** in the bar's order (REFMAN-03) */
        sections: z.array(ManualSectionSchema).min(1).max(MANUAL_SECTIONS_MAX),
    })
    .strict();
export type Manual = z.infer<typeof ManualSchema>;

/** What the manual names that the catalogue holds: its Reference sections, the actor list's id. */
export interface ManualRefs {
    manual?: Manual | undefined;
    reference: readonly ReferenceSection[];
    actorNotes?: { reference?: { id: string } | undefined } | undefined;
}

/** What each kind needs of an entry, as a reason when it lacks it (REFMAN-09). A person or an
 * item with no picture is drawn without one. */
function entryNeed(
    kind: ManualKind,
    section: ReferenceSection,
    e: ReferenceEntry,
    pad: string | undefined,
): string | undefined {
    if (kind === 'moves' && !(e.sequence && e.sequence.length > 0)) return 'needs a sequence';
    if (kind === 'obstacles' && !(e.needs && e.needs.length > 0) && e.needsText === undefined)
        return 'needs `needs` or `needsText`: what it takes';
    if (kind === 'controls' && !pad && entryPad(section, e) === undefined)
        return 'has no pad (name one on the section, the entry or the manual section)';
    return undefined;
}

/** What is wrong with one section's refs and the entries they name (REFMAN-06 to REFMAN-09). */
function sectionProblems(s: ManualSection, refs: ManualRefs): string[] {
    if (s.kind === 'onScreen') return [];
    const where = `manual section ${s.id}`;
    const byId = new Map(refs.reference.map(r => [r.id, r]));
    return (s.kind === 'story' && s.soFar ? [s.ref, s.soFar] : [s.ref]).flatMap(ref => {
        if (s.kind === 'bestiary')
            return ref === refs.actorNotes?.reference?.id
                ? []
                : [`${where}: ref "${ref}" is not the actor list's id`];
        const sec = byId.get(ref);
        if (!sec) return [`${where}: unknown reference section "${ref}"`];
        const pad = s.kind === 'controls' ? s.pad : undefined;
        return sec.entries.flatMap(e => {
            const need = entryNeed(s.kind, sec, e, pad);
            return need ? [`${where}: entry ${e.id} ${need}`] : [];
        });
    });
}

/** What is wrong with a manual: ids, refs and each kind's required fields (REFMAN-01 to 16). */
export function manualProblems(refs: ManualRefs): string[] {
    const { manual } = refs;
    if (!manual) return [];
    const ids = manual.sections.map(s => s.id);
    const twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    const stories = manual.sections.filter(s => s.kind === 'story').length;
    return [
        ...twice.map(id => `manual section ${id}: id used twice`),
        ...manual.sections.flatMap(s => sectionProblems(s, refs)),
        ...(stories > 1 ? ['manual: more than one story section'] : []),
        ...(manual.logo !== undefined && stories === 0
            ? ['manual: a logo opens the story section, and there is none']
            : []),
    ];
}

/** What the manual leaves out (REFMAN-39): a Reference section no page names, or an actor list no
 * bestiary draws, would lose its text when Ref is drawn as a manual. A pack with no manual is
 * drawn as before, so nothing is left out. */
export function manualReachProblems(refs: ManualRefs): string[] {
    const { manual } = refs;
    if (!manual) return [];
    const named = new Set(
        manual.sections.flatMap(s =>
            s.kind === 'onScreen' ? [] : s.kind === 'story' && s.soFar ? [s.ref, s.soFar] : [s.ref],
        ),
    );
    const actors = refs.actorNotes?.reference?.id;
    return [
        ...refs.reference
            .filter(r => !named.has(r.id))
            .map(
                r =>
                    `manual: reference section "${r.id}" is on no manual page, so its text would be lost`,
            ),
        ...(actors !== undefined && !named.has(actors)
            ? [
                  `manual: the actor list "${actors}" is on no manual page, so its enemies would be lost`,
              ]
            : []),
    ];
}

/** Whether a manual section's own `revealWhen` lets it be drawn: no `revealWhen`, or the level
 * shows everything, or it is met. Unknown is unmet (REFMAN-46). */
export function manualSectionRevealed(
    section: { id: string; revealWhen?: Condition | undefined },
    now: { result: ConditionResult; showsAll: boolean },
): boolean {
    return section.revealWhen === undefined || now.showsAll || now.result === 'met';
}

/** What `listedManualSections` needs of the web: which entries are shown now, how many actors. */
export interface ManualShown {
    shown: (entry: ReferenceEntry) => boolean;
    actorCount: number;
    /** the id of the actor list whose maps are not built (or being built), so it has no actors
     * yet: its bestiary page is still listed, for it says why (REFMAN-53) */
    actorsAwaitMaps?: string | undefined;
    /** a section's own `when` (met or unknown is shown), the manual section's included */
    whenHolds: (when: Condition | undefined) => boolean;
}

/** The sections the bar lists, in the pack's order: a section with nothing shown is left out
 * (REFMAN-04). A page holding only "?" held-back entries still counts: it has entries. */
export function listedManualSections(
    manual: Manual | undefined,
    reference: readonly ReferenceSection[],
    now: ManualShown,
): ManualSection[] {
    if (!manual) return [];
    const byId = new Map(reference.map(s => [s.id, s]));
    const count = (id: string) => {
        const sec = byId.get(id);
        return sec && now.whenHolds(sec.when) ? sec.entries.filter(now.shown).length : 0;
    };
    return manual.sections.filter(s => {
        if (!now.whenHolds(s.when)) return false;
        if (s.kind === 'onScreen') return s.callouts.length > 0;
        if (s.kind === 'bestiary') return now.actorCount > 0 || now.actorsAwaitMaps === s.ref;
        return count(s.ref) + (s.kind === 'story' && s.soFar ? count(s.soFar) : 0) > 0;
    });
}

/** Whether a section's Totals say how many there are (REFMAN-17). */
export const totalsOfAll = (s: Pick<ManualSection, 'totals'>): boolean => s.totals === 'ofAll';
