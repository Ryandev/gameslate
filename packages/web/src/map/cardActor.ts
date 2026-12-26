import { actorLabelToSlug, type MapLandmark } from '@gameslate/sdk';
import { findActorFacts, makeActorPictureSrc } from '../notes/actorNotes.js';
import type { MapPanelProps } from './map-types.js';

/* What the card of a live enemy's pin is given besides its hint: facts and picture (MAP-20,
 * QUEST-11), and what its health bar follows (MAP-303). */

type CardProps = Pick<
    MapPanelProps,
    'actorNotes' | 'gameId' | 'localActors' | 'localImageExt' | 'localAssetsRev'
>;

export function actorFor(lm: MapLandmark | undefined, p: CardProps) {
    const facts = findActorFacts(p.actorNotes ?? null, lm);
    const pictureSrc = makeActorPictureSrc(
        p.gameId,
        p.localActors,
        p.localImageExt,
        p.localAssetsRev,
    );
    return lm && facts
        ? { key: actorLabelToSlug(lm.label), facts, picture: pictureSrc(facts.picture) }
        : null;
}

/** The layers the card's enemy bar follows, or none with "Health bars" off (MAP-304). */
export const enemyBarsFor = (
    p: Pick<MapPanelProps, 'mapOptions' | 'mapConfig'>,
    givesHealth: boolean,
) =>
    p.mapOptions.showHealthBars === false ? undefined : { layers: p.mapConfig.layers, givesHealth };
