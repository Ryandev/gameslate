import {
    padUses,
    type PadButton,
    type PadId,
    type PadUse,
    type PadUses,
    type ReferenceEntry,
    type ReferenceRow,
    type SpoilerView,
} from '@mabelguide/sdk';
import { joinedName, padLines } from './padLabels.js';

/* A button whose every move waits for an item (PADREF-101): the page draws it as "?", built here
 * from the button alone, so nothing of the row (its label, its needs) reaches the page. */

/** One "?" for the waiting buttons of a line: they share a label, which counts a use once. */
function waitingUse(use: PadUse, buttons: readonly PadButton[]): PadUse {
    const take = buttons.length === 1 ? 'takes' : 'take';
    return {
        entryId: use.entryId,
        entryTitle: use.entryTitle,
        label: '?',
        text: '?',
        detail: `${joinedName(buttons.map(b => b.name))} ${take} something you haven’t found yet.`,
        buttons: buttons.map(b => b.id),
        with: [],
        needs: [],
        also: [],
    };
}

/** The pad's shown uses, and one "?" on each label's line that has none and a masked row waiting. */
export function padUsesDrawn(
    pad: PadId,
    entries: readonly ReferenceEntry[],
    view: (entry: ReferenceEntry) => SpoilerView,
    rowView: (row: ReferenceRow, entry: ReferenceEntry) => SpoilerView = () => 'shown',
): PadUses {
    const shown = padUses(pad, entries, view, rowView);
    const masked = padUses(pad, entries, view, (r, e) =>
        rowView(r, e) === 'masked' ? 'shown' : 'withheld',
    );
    const waiting = padLines(pad).flatMap(line => {
        if (line.some(b => shown.byButton.has(b.id))) return [];
        const uses = masked.uses.filter(u => line.some(b => u.buttons.includes(b.id)));
        const buttons = line.filter(b => uses.some(u => u.buttons.includes(b.id)));
        return uses[0] === undefined ? [] : [waitingUse(uses[0], buttons)];
    });
    return {
        uses: [...shown.uses, ...waiting],
        byButton: new Map([
            ...shown.byButton,
            ...waiting.flatMap(u => u.buttons.map(b => [b, [u]] as const)),
        ]),
    };
}
