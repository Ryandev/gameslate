import { z } from 'zod';
import type { Condition } from './condition.js';
import { PackConditionSchema } from './condition-schema.js';
import { CatalogueIdSchema as Id } from './catalogue/id.js';
import type { ReferenceEntry, ReferenceSection } from './guide.js';
import { PADS, type PadId } from './pads/index.js';
import type { SpoilerView } from './spoilers.js';

/*
 * A Ref entry's rows on the game's pad (docs/specs/pad-ref.md, #537): the row's words, the
 * joins of rows to buttons and the pack check. The drawing is the web's.
 */

/** What a move needs, in the words the core has (PADREF-21): a row's `when` takes 1 to 3. */
export const ROW_WHEN_WORDS = [
    'held',
    'tapped twice',
    'tapped fast',
    'in the air',
    'flying',
    'in water',
    'with a direction',
    'standing still',
    'running',
    'crouching',
    'aiming',
    'in battle',
    'in a menu',
    'holding something',
    'at the right spot',
    'pressed in',
    'pressed again',
] as const;
export const RowWhenSchema = z.enum(ROW_WHEN_WORDS);
export type RowWhen = z.infer<typeof RowWhenSchema>;
export const ROW_WHEN_MAX = 3;

/** The longest `short`: a few words fit a line beside the pad (PADREF-22). */
export const ROW_SHORT_MAX = 40;

/** The most buttons a row names, and the longest button id (PADREF-12). */
export const ROW_BUTTONS_MAX = 16;
export const ROW_BUTTON_ID_MAX = 24;

const ButtonIdsSchema = z
    .array(z.string().min(1).max(ROW_BUTTON_ID_MAX))
    .min(1)
    .max(ROW_BUTTONS_MAX);

/** The steps a row's `sequence` may hold: the words the web draws as arrows (PADREF-37). Six are
 * relative to the way the player faces; the last four are the N64's C buttons (PADREF-97). */
export const SEQUENCE_WORDS = [
    'a',
    'up',
    'down',
    'left',
    'right',
    'forward',
    'back',
    'up-forward',
    'down-forward',
    'up-back',
    'down-back',
    'c-up',
    'c-down',
    'c-left',
    'c-right',
] as const;
export const ROW_SEQUENCE_MAX = 8;
export const ROW_NEEDS_MAX = 6;
export const ROW_ALSO_MAX = 4;
export const ROW_ALSO_LENGTH = 40;
const isSequenceWord = (w: string) => SEQUENCE_WORDS.some(x => x === w.toLowerCase());
const SequenceWordSchema = z.string().refine(isSequenceWord, 'a word the pad draws');
/** The way a held D-pad is held: a sequence's words but `a`, which is no direction (PADREF-53), and
 * the C buttons, which are not the D-pad (PADREF-97). */
const isDirectionWord = (w: string) =>
    w.toLowerCase() !== 'a' && !w.toLowerCase().startsWith('c-') && isSequenceWord(w);
const DirectionWordSchema = z.string().refine(isDirectionWord, 'a direction the pad draws');
/** The id of the D-pad on every pad (`pads/*.ts`): the only button a direction may go on. */
const DPAD_ID = 'dpad';

/** A Ref entry's row: a label and its detail, and optionally the pad's buttons it is for. */
export const ReferenceRowSchema = z
    .object({
        label: z.string(),
        detail: z.string(),
        /** the pad's button ids you press: any of them does it; a group's id (the N64's `C`)
         * is all its buttons (PADREF-12, PADREF-17, PADREF-27) */
        buttons: ButtonIdsSchema.optional(),
        /** the buttons held meanwhile, never one that is also in `buttons` (PADREF-24) */
        with: ButtonIdsSchema.optional(),
        /** the way the D-pad, in `with` or pressed by itself in `buttons`, is held: `down` on
         * foot, `up` as the wolf. A D-pad without it stays valid (PADREF-53, PADREF-66) */
        withDirection: DirectionWordSchema.optional(),
        /** what the move needs: 1 to 3 words, none twice (PADREF-21, PADREF-23) */
        when: z
            .array(RowWhenSchema)
            .min(1)
            .max(ROW_WHEN_MAX)
            .refine(w => new Set(w).size === w.length, 'a word twice')
            .optional(),
        /** a few words for the line on the pad (PADREF-22, PADREF-26) */
        short: z.string().min(1).max(ROW_SHORT_MAX).optional(),
        /** the items it takes, all of them; another way is another row (PADREF-33) */
        needs: z.array(Id).min(1).max(ROW_NEEDS_MAX).optional(),
        /** held back until this holds, as an entry's (PADREF-34) */
        revealWhen: PackConditionSchema.optional(),
        /** plain needs that aren't collected things, always shown (PADREF-35) */
        also: z.array(z.string().min(1).max(ROW_ALSO_LENGTH)).min(1).max(ROW_ALSO_MAX).optional(),
        /** the motion before the press in `buttons` (PADREF-37) */
        sequence: z.array(SequenceWordSchema).min(1).max(ROW_SEQUENCE_MAX).optional(),
    })
    .strict();
export type ReferenceRow = z.infer<typeof ReferenceRowSchema>;

/** The pad an entry draws on: its own, else its section's; none draws as today (PADREF-18). */
export function entryPad(
    section: Pick<ReferenceSection, 'pad'>,
    entry: Pick<ReferenceEntry, 'pad'>,
): PadId | undefined {
    return entry.pad ?? section.pad;
}

/** The buttons of `pad` an id names: a button, or a group's buttons; none for an unknown id. */
function padIdButtons(pad: PadId, id: string): string[] {
    const p = PADS[pad];
    if (p.buttons.some(b => b.id === id)) return [id];
    return p.groups.some(g => g.id === id)
        ? p.buttons.filter(b => b.group === id).map(b => b.id)
        : [];
}

const expandIds = (pad: PadId, ids: readonly string[]) => [
    ...new Set(ids.flatMap(id => padIdButtons(pad, id))),
];

/** The names a label may be only of: ids and names of the buttons, folded (PADREF-26). */
function buttonNames(pad: PadId, ids: readonly string[]): Set<string> {
    const names = ids.flatMap(id => {
        const group = PADS[pad].groups.find(g => g.id === id);
        return group ? [id, group.name] : [id];
    });
    for (const id of expandIds(pad, ids)) {
        const b = PADS[pad].buttons.find(x => x.id === id);
        if (b) names.push(b.id, b.name);
    }
    return new Set(names.map(n => n.trim().toLowerCase()));
}

const NAMES_NOTHING = /^how\??$/i;

function idProblems(where: string, pad: PadId, field: string, ids: readonly string[]): string[] {
    return [...new Set(ids)].flatMap(b => {
        if (padIdButtons(pad, b).length === 0) return [`${where}: pad ${pad} has no button "${b}"`];
        return ids.indexOf(b) === ids.lastIndexOf(b)
            ? []
            : [`${where}: ${field} names button "${b}" twice`];
    });
}

function rowProblems(where: string, pad: PadId | undefined, row: ReferenceRow): string[] {
    const pressed = row.buttons ?? [];
    const held = row.with ?? [];
    const seq =
        row.sequence !== undefined && pressed.length === 0
            ? [`${where}: sequence needs buttons, the press`]
            : [];
    const dir =
        row.withDirection !== undefined && !held.includes(DPAD_ID) && !pressed.includes(DPAD_ID)
            ? [`${where}: \`withDirection\` needs the D-pad in \`buttons\` or \`with\``]
            : [];
    if (pressed.length + held.length === 0) return [...seq, ...dir];
    if (pad === undefined) return [...seq, ...dir, `${where}: names buttons but no pad is named`];
    if (pressed.length === 0)
        return [...seq, ...dir, `${where}: \`with\` needs \`buttons\`, what is pressed`];
    const both = new Set(expandIds(pad, pressed));
    return [
        ...seq,
        ...dir,
        ...idProblems(where, pad, 'buttons', pressed),
        ...idProblems(where, pad, 'with', held),
        ...expandIds(pad, held)
            .filter(b => both.has(b))
            .map(b => `${where}: button "${b}" is both pressed and held (with)`),
        ...(row.short === undefined &&
        buttonNames(pad, [...pressed, ...held]).has(row.label.trim().toLowerCase())
            ? [`${where}: label "${row.label}" only names its button: add a short`]
            : []),
    ];
}

/** What the pack check finds wrong with the rows' buttons (PADREF-17). */
export function padProblems(sections: readonly ReferenceSection[]): string[] {
    return sections.flatMap(sec =>
        sec.entries.flatMap(e =>
            (e.rows ?? []).flatMap((row, i) =>
                rowProblems(`reference ${sec.id}/${e.id} row ${i + 1}`, entryPad(sec, e), row),
            ),
        ),
    );
}

/** One row on the pad: what it does, and which entry it is in. */
export interface PadUse {
    entryId: string;
    entryTitle: string;
    label: string;
    detail: string;
    /** the words on the pad's line: `short`, else the label, else the entry's title when the
     * label only names a button or is "How" (PADREF-26) */
    text: string;
    short?: string;
    when?: readonly RowWhen[];
    /** what is pressed (a group's id is its buttons) */
    buttons: readonly string[];
    /** what is held meanwhile; the use is listed under these too (PADREF-24) */
    with: readonly string[];
    /** the way the D-pad is held, lowercased, when the row says: in `with` or in `buttons`
     * (PADREF-55, PADREF-67) */
    withDirection?: string;
    /** the items it takes, all of them (PADREF-33), and its plain needs (PADREF-35) */
    needs: readonly string[];
    also: readonly string[];
    /** the motion before the press (PADREF-37) */
    sequence?: readonly string[];
}

export interface PadUses {
    /** every shown row with buttons, in order (PADREF-12) */
    uses: PadUse[];
    /** a button's shown uses, pressed or held; a button with none is not here */
    byButton: ReadonlyMap<string, readonly PadUse[]>;
}

function useOf(pad: PadId, e: ReferenceEntry, row: ReferenceRow): PadUse | undefined {
    const buttons = expandIds(pad, row.buttons ?? []);
    if (buttons.length === 0) return undefined;
    const held = expandIds(pad, row.with ?? []).filter(b => !buttons.includes(b));
    const names = buttonNames(pad, [...(row.buttons ?? []), ...(row.with ?? [])]);
    const label = row.label.trim();
    const nameless = names.has(label.toLowerCase()) || NAMES_NOTHING.test(label);
    return {
        entryId: e.id,
        entryTitle: e.title,
        label: row.label,
        detail: row.detail,
        text: row.short ?? (nameless ? e.title : row.label),
        buttons,
        with: held,
        needs: row.needs ?? [],
        also: row.also ?? [],
        ...(row.sequence === undefined ? {} : { sequence: row.sequence.map(w => w.toLowerCase()) }),
        ...(row.withDirection === undefined
            ? {}
            : { withDirection: row.withDirection.toLowerCase() }),
        ...(row.short === undefined ? {} : { short: row.short }),
        ...(row.when === undefined ? {} : { when: row.when }),
    };
}

/**
 * The rows of `entries` that are done on `pad`, joined to its buttons (PADREF-12). `view` is
 * each entry's spoiler view, as the page works it out (`spoilerView`); only a `shown` entry's
 * rows count, so a move not learnt is neither shown nor counted (PADREF-07). Buttons the pad
 * doesn't have are left out (the pack check refuses them).
 */
export function padUses(
    pad: PadId,
    entries: readonly ReferenceEntry[],
    view: (entry: ReferenceEntry) => SpoilerView,
    rowView: (row: ReferenceRow, entry: ReferenceEntry) => SpoilerView = () => 'shown',
): PadUses {
    const uses = entries
        .filter(e => view(e) === 'shown')
        .flatMap(e =>
            (e.rows ?? [])
                .filter(row => rowView(row, e) === 'shown')
                .flatMap(row => useOf(pad, e, row) ?? []),
        );
    const byButton = new Map<string, PadUse[]>();
    for (const use of uses)
        for (const b of [...use.buttons, ...use.with])
            byButton.set(b, [...(byButton.get(b) ?? []), use]);
    return { uses, byButton };
}

/** One set of moves on one pad: the entries drawn together (PADREF-25). */
export interface PadSet {
    /** the entry that has its own pad, or `shared` */
    id: string;
    pad: PadId;
    entries: readonly ReferenceEntry[];
}

/**
 * Which entries of a section share a pad (PADREF-25). Entries under the section's `pad` merge
 * onto one pad. An entry naming its own `pad` is a set of its own, plus the shared ones: two
 * such sets (Sonic by day and by night) are two sets, to switch between, never merged.
 */
export function padSets(section: ReferenceSection): PadSet[] {
    const shared =
        section.pad === undefined ? [] : section.entries.filter(e => e.pad === undefined);
    const own = section.entries.flatMap(e =>
        e.pad === undefined ? [] : [{ id: e.id, pad: e.pad, entries: [e, ...shared] }],
    );
    if (own.length > 0) return own;
    return section.pad !== undefined && shared.length > 0
        ? [{ id: 'shared', pad: section.pad, entries: shared }]
        : [];
}

/** A button's count of uses and its plain use: the first with no `when`, `with`, `needs` or `also`, else the first (PADREF-13, PADREF-38). */
export function buttonSummary(uses: readonly PadUse[]): {
    count: number;
    plain: PadUse | undefined;
} {
    return {
        count: uses.length,
        plain:
            uses.find(
                u =>
                    u.when === undefined &&
                    u.with.length === 0 &&
                    u.needs.length === 0 &&
                    u.also.length === 0,
            ) ?? uses[0],
    };
}

/** A place on the pad that can be tapped: one button, or a group sharing a tap area. */
export interface PadTapTarget {
    /** the button's id, or the group's */
    id: string;
    /** the buttons a tap on it shows the uses of */
    buttons: readonly string[];
    /** whether any of them does something; the rest are faint (PADREF-14) */
    tappable: boolean;
}

/** The pad's tap targets: each ungrouped button, and each group once (PADREF-14). */
export function padTapTargets(
    pad: PadId,
    byButton: ReadonlyMap<string, readonly PadUse[]>,
): PadTapTarget[] {
    const p = PADS[pad];
    const does = (id: string) => (byButton.get(id)?.length ?? 0) > 0;
    const single = p.buttons
        .filter(b => b.group === undefined)
        .map(b => ({ id: b.id, buttons: [b.id], tappable: does(b.id) }));
    const groups = p.groups.map(g => {
        const buttons = p.buttons.filter(b => b.group === g.id).map(b => b.id);
        return { id: g.id, buttons, tappable: buttons.some(does) };
    });
    return [...single, ...groups];
}

/** The conditions that hold an entry's rows back, labelled for the pack check (PADREF-34). */
export function rowRevealSites(where: string, e: ReferenceEntry): [string, Condition][] {
    return (e.rows ?? []).flatMap((row, i): [string, Condition][] =>
        row.revealWhen ? [[`${where} row ${i + 1}.revealWhen`, row.revealWhen]] : [],
    );
}

/** The item ids an entry's rows need, with where, for the check that the catalogue has them
 * (PADREF-33). */
export function rowNeedRefs(where: string, e: ReferenceEntry): [string, string][] {
    return (e.rows ?? []).flatMap((row, i): [string, string][] =>
        (row.needs ?? []).map((n): [string, string] => [`${where} row ${i + 1}.needs`, n]),
    );
}
