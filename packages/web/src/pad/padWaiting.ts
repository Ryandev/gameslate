import {
    PADS,
    padUses,
    type PadId,
    type PadUse,
    type PadUses,
    type ReferenceEntry,
    type ReferenceRow,
    type SpoilerView,
} from '@mabelguide/sdk';

/* A button whose every move waits for an item (PADREF-101): the page draws it as "?", built here
 * from the button alone, so nothing of the row (its label, its needs) reaches the page. */

const waitingUse = (pad: PadId, use: PadUse, button: string): PadUse => {
    const name = PADS[pad].buttons.find(b => b.id === button)?.name ?? button;
    return {
        entryId: use.entryId,
        entryTitle: use.entryTitle,
        label: '?',
        text: '?',
        detail: `${name} takes something you haven’t found yet.`,
        buttons: [button],
        with: [],
        needs: [],
        also: [],
    };
};

/** The pad's shown uses, and one "?" on each button that has none and a masked row waiting. */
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
    const waiting = new Map<string, PadUse>();
    for (const use of masked.uses)
        for (const b of use.buttons)
            if (!shown.byButton.has(b)) waiting.set(b, waitingUse(pad, use, b));
    return {
        uses: [...shown.uses, ...waiting.values()],
        byButton: new Map([...shown.byButton, ...[...waiting].map(([b, u]) => [b, [u]] as const)]),
    };
}
