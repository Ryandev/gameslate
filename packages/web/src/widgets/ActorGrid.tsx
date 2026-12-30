import { spoilerKey, type ActorFacts, type GameState } from '@mabelguide/sdk';
import { ActorFactsCard, type ActorMark } from './ActorFactsCard.js';
import { PictureGrid, type PictureTile } from './PictureGrid.js';
import { RevealButton, UnseenMark } from './Spoilers.js';
import { RowDetails } from './RowDetails.js';

/*
 * QUEST-80 to QUEST-86: Ref's enemies as a grid of pictures with the name beneath, as many columns
 * as fit. The facts of the tapped one open as a full-width row of the grid right under the tapped
 * picture's row, pushing the rows below down, with a mark pointing at the picture; the same
 * picture closes them, another moves them, and the tapped picture stays where it was.
 */

export interface GridTile extends PictureTile {
    facts: ActorFacts;
    mark: ActorMark;
}

function Details({ tile, state, tip }: { tile: GridTile; state: GameState | null; tip: number }) {
    return (
        <RowDetails
            scrollKey={tile.dom}
            tip={tip}
            id={`actor-details-${tile.dom}`}
            label={tile.unseen ? 'Not seen yet' : `${tile.name}, details`}
        >
            {tile.unseen ? (
                <p className="actor-unseen">
                    <UnseenMark />
                    <RevealButton revealKey={spoilerKey.actor(tile.key)} />
                </p>
            ) : (
                <>
                    <h3 className="actor-details-name">{tile.name}</h3>
                    <ActorFactsCard
                        actor={tile.key}
                        facts={tile.facts}
                        picture={tile.picture}
                        mark={tile.mark}
                        state={state}
                    />
                </>
            )}
        </RowDetails>
    );
}

export function ActorGrid({
    tiles,
    state,
    openKey,
    onOpen,
    showMark,
}: {
    tiles: readonly GridTile[];
    state: GameState | null;
    openKey: string | null;
    onOpen: (key: string | null) => void;
    /** false when no entry of the section has a record: the section's title says it once */
    showMark: boolean;
}) {
    return (
        <PictureGrid
            tiles={tiles}
            openKey={openKey}
            onOpen={onOpen}
            showMark={showMark}
            details={(tile, tip) => (
                <Details key={`details-${tile.dom}`} tile={tile} state={state} tip={tip} />
            )}
        />
    );
}
