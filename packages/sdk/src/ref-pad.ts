import { z } from 'zod';
import type { ReferenceEntry, ReferenceSection } from './guide.js';
import { PADS, type PadId } from './pads/index.js';
import type { SpoilerView } from './spoilers.js';

/*
 * A Ref entry's rows on the game's pad (docs/specs/pad-ref.md, #537): the row's words, the
 * joins of rows to buttons and the pack check. The drawing is the web's.
 */

/** What a move needs, in the words the core has (PADREF-21): a row's `when`. */
export const ROW_WHEN_WORDS = [
    'held',
    'tapped twice',
    'in the air',
    'on the ground',
    'with another button',
    'with a direction',
    'standing still',
    'running',
    'crouching',
    'aiming',
    'underwater',
    'charged',
] as const;
export type RowWhen = (typeof ROW_WHEN_WORDS)[number];

/** The longest `short`: a few words fit a line beside the pad (PADREF-22). */
export const ROW_SHORT_MAX = 40;

/** The most buttons a row names, and the longest button id (PADREF-12). */
export const ROW_BUTTONS_MAX = 16;
export const ROW_BUTTON_ID_MAX = 24;

/** A Ref entry's row: a label and its detail, and optionally the pad's buttons it is for. */
export const ReferenceRowSchema = z
    .object({
        label: z.string(),
        detail: z.string(),
        /** the pad's button ids it is done with (PADREF-12, PADREF-17) */
        buttons: z
            .array(z.string().min(1).max(ROW_BUTTON_ID_MAX))
            .min(1)
            .max(ROW_BUTTONS_MAX)
            .optional(),
        /** what the move needs (PADREF-21) */
        when: z.enum(ROW_WHEN_WORDS).optional(),
        /** a few words for the line on the pad (PADREF-22) */
        short: z.string().min(1).max(ROW_SHORT_MAX).optional(),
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

function rowProblems(where: string, pad: PadId | undefined, row: ReferenceRow): string[] {
    const named = row.buttons ?? [];
    if (named.length === 0) return [];
    if (pad === undefined) return [`${where}: names buttons but no pad is named`];
    const known = new Set(PADS[pad].buttons.map(b => b.id));
    return [...new Set(named)].flatMap(b => {
        if (!known.has(b)) return [`${where}: pad ${pad} has no button "${b}"`];
        return named.indexOf(b) === named.lastIndexOf(b)
            ? []
            : [`${where}: names button "${b}" twice`];
    });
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
    short?: string;
    when?: RowWhen;
    buttons: readonly string[];
}

export interface PadUses {
    /** every shown row with buttons, in order (PADREF-12) */
    uses: PadUse[];
    /** a button's shown uses; a button with none is not here */
    byButton: ReadonlyMap<string, readonly PadUse[]>;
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
): PadUses {
    const known = new Set(PADS[pad].buttons.map(b => b.id));
    const uses: PadUse[] = [];
    const byButton = new Map<string, PadUse[]>();
    for (const e of entries) {
        if (view(e) !== 'shown') continue;
        for (const row of e.rows ?? []) {
            const buttons = [...new Set(row.buttons ?? [])].filter(b => known.has(b));
            if (buttons.length === 0) continue;
            const use: PadUse = {
                entryId: e.id,
                entryTitle: e.title,
                label: row.label,
                detail: row.detail,
                buttons,
                ...(row.short === undefined ? {} : { short: row.short }),
                ...(row.when === undefined ? {} : { when: row.when }),
            };
            uses.push(use);
            for (const b of buttons) byButton.set(b, [...(byButton.get(b) ?? []), use]);
        }
    }
    return { uses, byButton };
}

/** A button's count of uses and its plain use: the first with no `when`, else the first (PADREF-13). */
export function buttonSummary(uses: readonly PadUse[]): {
    count: number;
    plain: PadUse | undefined;
} {
    return { count: uses.length, plain: uses.find(u => u.when === undefined) ?? uses[0] };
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
