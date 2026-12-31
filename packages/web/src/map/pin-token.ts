import { actorLabelToSlug, findPinIcon, type GameState, type PinRule } from '@mabelguide/sdk';
import { actorNotesKey } from '../notes/actorNotes.js';
import type { ImageExt } from '../widgets/common.js';
import { bossNotesKeys } from './bossPins.js';
import type { MapPanelProps } from './map-types.js';

/* Which of the pictures built on the player's PC a mark on the Map is drawn with. */

/** Locally extracted art for the map, by kind; absent until `extract-assets` has run. */
export interface LocalPinArt {
    gameId: string | null | undefined;
    actors: Set<string> | undefined;
    icons: Set<string> | undefined;
    /** the game's image format, which its actors' and icons' pictures share (ITEMS-47) */
    imageExt: ImageExt;
    gameState: GameState | null;
    pinRules: readonly PinRule[];
    /** the objectives active here: a pin that needs one is called by its numbered label (MAP-108) */
    activeObjectives: MapPanelProps['activeObjectives'];
    /** the player's actor notes: an actor that names its own entry draws that entry's picture (MAP-457) */
    actorNotes: MapPanelProps['actorNotes'];
}

/** The map panel's extracted art, for the pins */
export const localPinArt = (
    p: Pick<
        MapPanelProps,
        | 'gameId'
        | 'localActors'
        | 'localIcons'
        | 'localImageExt'
        | 'pinRules'
        | 'activeObjectives'
        | 'actorNotes'
    >,
    gameState: GameState | null,
): LocalPinArt => ({
    gameId: p.gameId,
    actors: p.localActors,
    icons: p.localIcons,
    imageExt: p.localImageExt,
    gameState,
    pinRules: p.pinRules,
    activeObjectives: p.activeObjectives,
    actorNotes: p.actorNotes,
});

type TokenPin = { id: string; kind: string; label: string; notes?: string; category?: string };

/* The built actor picture of a pin: the one kept under its entry's key or its name's (MAP-457), else
 * the one its entry gives as its `picture`, as its card draws (MAP-632). A boss's pin of two bosses
 * has two on its card and room for neither here. */
function findActorPicture(art: LocalPinArt, pin: TokenPin): string | undefined {
    const notes = art.actorNotes ?? {};
    const isActor = pin.kind === 'enemy' || pin.kind === 'npc';
    const own = isActor ? actorNotesKey(notes, pin) : undefined;
    const slug = own ?? actorLabelToSlug(pin.label);
    if (art.actors?.has(slug)) return slug;
    const keys = own === undefined ? bossNotesKeys(notes, pin) : [own];
    const [key] = keys;
    const picture = key !== undefined && keys.length === 1 ? notes[key]?.picture : undefined;
    return picture !== undefined && art.actors?.has(picture) ? picture : undefined;
}

/** A pin's token image: the actor's model render, else the pack's icon for it, else none. */
export function pinTokenUrl(art: LocalPinArt, pin: TokenPin): string | null {
    /* one the game itself calls "?" is given nothing that could say what it is, an icon neither (MAP-302) */
    if (!art.gameId || pin.label === '?') return null;
    const actor = findActorPicture(art, pin);
    if (actor !== undefined) return `/local-assets/${art.gameId}/actors/${actor}.${art.imageExt}`;
    const icon = art.gameState ? findPinIcon(pin, art.pinRules, art.gameState) : undefined;
    if (icon && art.icons?.has(icon))
        return `/local-assets/${art.gameId}/icons/${icon}.${art.imageExt}`;
    return null;
}
