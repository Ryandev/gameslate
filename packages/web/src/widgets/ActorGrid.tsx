import { spoilerKey, type ActorFacts, type GameState } from '@gameslate/sdk';
import { Fragment, useRef, type KeyboardEvent } from 'react';
import { useGridColumns } from '../hooks/useGridColumns.js';
import { ActorFactsCard, type ActorMark } from './ActorFactsCard.js';
import { arrowTarget, detailsAfter, tipPercent } from './actorGridLayout.js';
import { StatusMark } from './GuideBits.js';
import { RevealButton, UnseenMark } from './Spoilers.js';
import { RowDetails, useKeepInPlace } from './RowDetails.js';

/*
 * QUEST-80 to QUEST-86: Ref's enemies as a grid of pictures with the name beneath, as many columns
 * as fit. The facts of the tapped one open as a full-width row of the grid right under the tapped
 * picture's row, pushing the rows below down, with a mark pointing at the picture; the same
 * picture closes them, another moves them, and the tapped picture stays where it was.
 */

export interface GridTile {
    key: string;
    name: string;
    facts: ActorFacts;
    mark: ActorMark;
    /** the built picture's URL; none draws the name alone */
    picture: string | null;
    /** held back by the spoiler level: a "?" with no name, its Reveal in what opens (QUEST-87) */
    unseen?: boolean;
    /**
     * What reaches the DOM (data-*, id, aria-*): the actor's key, which is its name's slug, so a
     * held-back one gets an opaque one by place instead, never the name (QUEST-89).
     */
    dom: string;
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

function Tile({
    tile: t,
    isOpen,
    showMark,
    onTap,
}: {
    tile: GridTile;
    isOpen: boolean;
    showMark: boolean;
    onTap: (tile: GridTile, el: HTMLElement) => void;
}) {
    return (
        <div
            data-tile={t.dom}
            className={`guide-entry actor-entry actor-tile is-${t.mark} ${isOpen ? 'is-open' : ''}`}
        >
            <button
                type="button"
                className="actor-tile-btn"
                aria-expanded={isOpen}
                aria-controls={isOpen ? `actor-details-${t.dom}` : undefined}
                onClick={e => onTap(t, e.currentTarget)}
            >
                {t.unseen ? (
                    <span className="actor-tile-blank is-unseen">
                        <UnseenMark />
                    </span>
                ) : t.picture ? (
                    <img
                        className="actor-thumb actor-tile-pic"
                        src={t.picture}
                        alt=""
                        loading="lazy"
                        decoding="async"
                    />
                ) : (
                    <span className="actor-tile-blank" aria-hidden="true" />
                )}
                {!t.unseen && (
                    <span className="actor-tile-label">
                        <span className="actor-tile-name" title={t.name}>
                            {t.name}
                        </span>
                        {showMark && <StatusMark status={t.mark} kind="actor" />}
                    </span>
                )}
            </button>
        </div>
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
    const grid = useRef<HTMLDivElement>(null);
    const columns = useGridColumns(grid);
    const remember = useKeepInPlace(grid, openKey);
    const openIndex = tiles.findIndex(t => t.key === openKey);
    const open = openIndex >= 0 ? tiles[openIndex] : undefined;
    const after = open ? detailsAfter(openIndex, columns, tiles.length) : -1;

    const buttons = () => [
        ...(grid.current?.querySelectorAll<HTMLElement>('.actor-tile-btn') ?? []),
    ];
    const tap = (tile: GridTile, el: HTMLElement) => {
        remember(tile.dom, el);
        onOpen(openKey === tile.key ? null : tile.key);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const list = buttons();
        const at = list.findIndex(b => b === e.target);
        if (e.key === 'Escape' && open) {
            /* only while details are open: else Escape is the enclosing panel's to hear */
            e.stopPropagation();
            /* back on the picture whose details close, so the keys carry on from it */
            onOpen(null);
            list[openIndex]?.focus();
            return;
        }
        if (at < 0 || !e.key.startsWith('Arrow')) return;
        e.preventDefault();
        list[arrowTarget(e.key, at, columns, list.length)]?.focus();
    };

    return (
        <div ref={grid} className="actor-grid" onKeyDown={onKeyDown}>
            {tiles.map((t, i) => (
                <Fragment key={t.dom}>
                    <Tile tile={t} isOpen={t.key === openKey} showMark={showMark} onTap={tap} />
                    {open && i === after && (
                        <Details
                            key={`details-${open.dom}`}
                            tile={open}
                            state={state}
                            tip={tipPercent(openIndex, columns)}
                        />
                    )}
                </Fragment>
            ))}
        </div>
    );
}
