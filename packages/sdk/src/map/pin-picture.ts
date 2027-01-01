import type { PinRule } from '../catalogue/catalogue.js';
import type { StepShow } from '../guide.js';
import { actorLabelToSlug } from './actor-slug.js';
import type { ActorNotesFile } from './actor-notes.js';
import { findPinIconAt, type PinRef } from './pins.js';

/*
 * Which built picture a thing on the Map or in Missions is drawn with. The app and the count of a
 * game's pictures (SUPPORT-50) both ask here, so a picture counts only when the app would find it.
 */

type ActorNotes = ActorNotesFile['actors'];

/** What the game itself calls one it doesn't name yet (MAP-302): nothing may say who it is. */
const isUnnamed = ({ label }: { label: string }): boolean => label === '?';

/** A picture the game's build made: `local-assets/<game>/<folder>/<id>`. */
export interface BuiltPicture {
    folder: 'actors' | 'icons';
    id: string;
}

export interface BuiltPictures {
    actors?: ReadonlySet<string> | undefined;
    icons?: ReadonlySet<string> | undefined;
    actorNotes?: ActorNotes | null | undefined;
}

/** The notes entry of an actor: the one it names, else its label's key; none when the file lacks
 * both, and none for one the game calls "?" (MAP-632), whatever it names. The one place the key is
 * worked out: the card's facts and the token's picture use it. */
export function actorNotesKey(
    notes: ActorNotes,
    pin: { label: string; notes?: string | undefined },
): string | undefined {
    if (isUnnamed(pin)) return undefined;
    if (pin.notes !== undefined && Object.hasOwn(notes, pin.notes)) return pin.notes;
    const key = actorLabelToSlug(pin.label);
    return Object.hasOwn(notes, key) ? key : undefined;
}

/** The plugins file a boss's pin under this category (MAP-364), so no pack says anything more. */
export const BOSS_CATEGORY = 'bosses';

/**
 * The notes entries a boss's pin names: every boss whose key is a run of the pin's words, slugged the
 * same way, the longest name winning ("Slogra and Gaibon" names both; MAP-386).
 */
export function bossNotesKeys(
    notes: ActorNotes,
    pin: { label: string; category?: string | undefined },
): string[] {
    if (pin.category !== BOSS_CATEGORY) return [];
    const slug = `_${actorLabelToSlug(pin.label)}_`;
    const wordsOf = (key: string) => new Set(key.split('_'));
    const within = (a: string, b: string) => [...wordsOf(a)].every(w => wordsOf(b).has(w));
    const matched = Object.keys(notes).filter(key => key !== '' && slug.includes(`_${key}_`));
    return matched.filter(
        key => !matched.some(o => wordsOf(o).size > wordsOf(key).size && within(key, o)),
    );
}

/* the pin's own entry when it has one, else the boss entries its label names */
function notesKeysOf(
    notes: ActorNotes,
    pin: { label: string; category?: string | undefined },
    own: string | undefined,
): string[] {
    return own === undefined ? bossNotesKeys(notes, pin) : [own];
}

/** Whether the app draws a boss for its pin: on the mark, or on the card a tap opens. */
export function hasBossPicture(
    pin: PinRef & { notes?: string | undefined; category?: string | undefined },
    built: BuiltPictures,
    at: { pinRules: readonly PinRule[]; locationId: string | undefined },
): boolean {
    const notes = built.actorNotes;
    const own = notes ? actorNotesKey(notes, pin) : undefined;
    const keys = notes ? notesKeysOf(notes, pin, own) : [];
    const isDrawn = (picture: string | undefined) =>
        picture !== undefined && (built.actors?.has(picture) ?? false);
    return (
        keys.some(key => isDrawn(notes?.[key]?.picture)) ||
        findPinPicture(pin, built, at) !== undefined
    );
}

/** A pin's own picture: the actor's, else the pack's icon for it, else none. `locationId` is the
 * place it is looked at in. */
export function findPinPicture(
    pin: PinRef & { notes?: string | undefined },
    built: BuiltPictures,
    { pinRules, locationId }: { pinRules: readonly PinRule[]; locationId: string | undefined },
): BuiltPicture | undefined {
    /* nor an icon, for a rule can match one by its kind alone (MAP-632) */
    if (isUnnamed(pin)) return undefined;
    /* an enemy or NPC that names its own entry draws that entry's picture, as its card draws its
     * facts (MAP-457); else its label's */
    const isActor = pin.kind === 'enemy' || pin.kind === 'npc';
    const key = isActor && built.actorNotes ? actorNotesKey(built.actorNotes, pin) : undefined;
    const slug = key ?? actorLabelToSlug(pin.label);
    if (built.actors?.has(slug)) return { folder: 'actors', id: slug };
    const icon = findPinIconAt(pin, pinRules, locationId);
    return icon !== undefined && built.icons?.has(icon) ? { folder: 'icons', id: icon } : undefined;
}

/** The actor picture a `shows` entry names: an actor with no notes entry is still a picture, its id
 * being the picture's (a person the notes file doesn't list). */
export const shownActorPicture = (
    show: Extract<StepShow, { actor: string }>,
    notes: ActorNotes | null | undefined,
): string => notes?.[show.actor]?.picture ?? show.actor;
