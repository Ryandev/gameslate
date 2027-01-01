import type { Condition, ConditionResult } from './condition.js';
import type { ReferenceEntry, ReferenceSection } from './guide-schema.js';
import { entryPad } from './ref-pad.js';
import type { Manual, ManualKind, ManualSection } from './ref-manual-schema.js';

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

/** The most sections (the bar must fit a phone's swipe), the longest bar label, the most
 * callouts on one picture (REFMAN-02, REFMAN-10, REFMAN-14). */
export const MANUAL_SECTIONS_MAX = 16;
export const MANUAL_TITLE_MAX = 24;
export const MANUAL_CALLOUTS_MAX = 12;

/** The nearest two callouts may be, as a share of the picture's width and height (REFMAN-10). */
export const CALLOUT_MIN_GAP = 0.05;

/** No two of the places are closer than `CALLOUT_MIN_GAP`. */
export const apart = (places: readonly (readonly [number, number])[]): boolean =>
    places.every((a, i) =>
        places.every((b, j) => i >= j || Math.hypot(a[0] - b[0], a[1] - b[1]) >= CALLOUT_MIN_GAP),
    );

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
        if (s.kind === 'bestiary') return now.actorCount > 0;
        return count(s.ref) + (s.kind === 'story' && s.soFar ? count(s.soFar) : 0) > 0;
    });
}

/** Whether a section's Totals say how many there are (REFMAN-17). */
export const totalsOfAll = (s: Pick<ManualSection, 'totals'>): boolean => s.totals === 'ofAll';
