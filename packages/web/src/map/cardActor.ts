import { actorLabelToSlug, type ActorFacts, type MapLandmark } from '@gameslate/sdk';
import { isBossPin, nameIsInPin } from './bossPins.js';
import { findActorFacts, makeActorPictureSrc } from '../notes/actorNotes.js';
import type { MapPanelProps } from './map-types.js';

/* What the card of a live enemy's pin is given besides its hint: facts and picture (MAP-20,
 * QUEST-11), and what its health bar follows (MAP-303). */

type CardProps = Pick<
    MapPanelProps,
    'actorNotes' | 'gameId' | 'localActors' | 'localImageExt' | 'localAssetsRev'
>;

export type CardActor = { key: string; facts: ActorFacts; picture: string | null };

/**
 * The actor notes a pin's card shows: a live enemy's or NPC's own; a boss pin's (category
 * `bosses`) of every boss its name holds, as MAP-366 reads a name; none for a pin the level
 * holds back (`hidden`), so no note names a boss the level keeps from the player (MAP-386).
 */
export function actorsFor(lm: MapLandmark | undefined, p: CardProps, hidden: boolean): CardActor[] {
    const notes = p.actorNotes ?? null;
    if (!lm || !notes || hidden) return [];
    const pictureSrc = makeActorPictureSrc(
        p.gameId,
        p.localActors,
        p.localImageExt,
        p.localAssetsRev,
    );
    const card = (key: string, facts: ActorFacts): CardActor => ({
        key,
        facts,
        picture: pictureSrc(facts.picture),
    });
    const own = findActorFacts(notes, lm);
    if (own) return [card(actorLabelToSlug(lm.label), own)];
    if (!isBossPin(lm)) return [];
    return Object.entries(notes)
        .filter(([key]) => nameIsInPin(key.replace(/_/g, ' '), lm.label))
        .map(([key, facts]) => card(key, facts));
}

/** `actorsFor` for a card's pin, "hidden" being a "?" pin of the level (`unseen`, SPOILERS-12). */
export const actorsOfCard = (
    lm: MapLandmark | undefined,
    p: CardProps,
    unseen: ReadonlySet<string>,
): CardActor[] => actorsFor(lm, p, lm !== undefined && unseen.has(lm.id));

/** The layers the card's enemy bar follows, or none with "Health bars" off (MAP-304). */
export const enemyBarsFor = (p: Pick<MapPanelProps, 'mapOptions' | 'mapConfig' | 'gameId'>) =>
    p.mapOptions.showHealthBars === false
        ? undefined
        : { layers: p.mapConfig.layers, gameId: p.gameId };
