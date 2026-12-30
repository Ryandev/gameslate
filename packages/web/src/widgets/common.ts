import type { Catalogue, GameState, PackData, ReferenceSection } from '@mabelguide/sdk';
import {
    collectReferences,
    createEvaluationContext,
    referenceNow,
    slotItemIds,
} from '@mabelguide/sdk';
import type { PanelId } from '../settings/appConfig.js';
import type { LocalAssets } from '../session/registryData.js';

/** Builds a local-assets icon URL when the icon was extracted on the PC, else null. */
export type IconUrl = (iconId: string | undefined) => string | null;

/** The game's image format, from its asset index (`imageExt`): one for all its pictures (ITEMS-47). */
export type ImageExt = LocalAssets['imageExt'];

export function makeIconUrl(
    gameId: string | null,
    extracted: ReadonlySet<string>,
    ext: ImageExt,
): IconUrl {
    return iconId =>
        gameId && iconId && extracted.has(iconId)
            ? `/local-assets/${gameId}/icons/${iconId}.${ext}`
            : null;
}

/** "Needs:" text from requirement alternatives; null when there is no data. */
export function formatNeeds(needs: string[][] | undefined): string | null {
    if (!needs) return null;
    if (needs.length === 0) return "nothing special once you're in this area";
    return needs.map(alt => alt.join(' · ')).join('  — or —  ');
}

/** Ask-the-AI callback shared by widgets (prompt goes to Chat). */
export type AskGuide = (prompt: string) => void;

/** The catalogue's Ref sections as drawn now: a `when` that reads unmet leaves its part out (QUEST-44). */
function drawnReference(catalogue: Catalogue, state: GameState | null): ReferenceSection[] {
    if (!state) return catalogue.reference;
    return referenceNow(catalogue.reference, state, createEvaluationContext(catalogue, state));
}

/** Sections to draw: the pack's own, or its actor list once its notes are built (QUEST-09). */
export function packHasReference(
    pack: PackData | undefined,
    actorNotesBuilt: boolean,
    state: GameState | null = null,
): boolean {
    return Boolean(
        pack &&
        (drawnReference(pack.catalogue, state).length > 0 ||
            (pack.catalogue.actorNotes?.reference && actorNotesBuilt)),
    );
}

/**
 * Whether a game's pack offers a panel: Reference only when it has sections, the map unless the
 * pack leaves it out. With no pack yet (no game), the map stays: it shows the waiting state.
 */
export function packOffersPanel(
    pack: PackData | undefined,
    panel: PanelId,
    actorNotesBuilt: boolean,
    state: GameState | null = null,
): boolean {
    if (panel === 'reference') return packHasReference(pack, actorNotesBuilt, state);
    if (panel === 'map') return pack?.panels?.map !== false;
    return true;
}

/**
 * Items a slot grid or a Reference entry already displays, so the plain item list can skip them.
 * An entry its `when` leaves out isn't drawn, so it shows nothing (QUEST-45).
 */
export function itemsShownElsewhere(
    catalogue: Catalogue,
    state: GameState | null = null,
): Set<string> {
    const ids = new Set<string>();
    for (const layout of catalogue.inventoryLayouts) {
        if (layout.kind === 'slotGrid') {
            for (const slot of layout.slots) slotItemIds(slot).forEach(id => ids.add(id));
        }
    }
    for (const section of drawnReference(catalogue, state)) {
        for (const entry of section.entries) {
            /* an entry naming its item shows it (Quest's slot sections: the spiritual stones) */
            if (entry.item) ids.add(entry.item);
            if (entry.revealWhen)
                collectReferences(entry.revealWhen).items.forEach(id => ids.add(id));
        }
    }
    return ids;
}
