import { spoilerKey, type ActorFacts, type GameState } from '@gameslate/sdk';
import { Fragment, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { useGridColumns } from '../hooks/useGridColumns.js';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { ActorFactsCard, type ActorMark } from './ActorFactsCard.js';
import { arrowTarget, detailsAfter, tipPercent } from './actorGridLayout.js';
import { StatusMark } from './GuideBits.js';
import { RevealButton, UnseenMark } from './Spoilers.js';
import { keepInPlace } from './keepInPlace.js';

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
}

function Details({ tile, state, tip }: { tile: GridTile; state: GameState | null; tip: number }) {
    /* what opens comes into view (design rule 11 of the UI checklist) */
    const ref = useScrolledIntoView<HTMLDivElement>(tile.key, true);
    /* the pointer mark's place across the width (a custom property is not a typed style) */
    useLayoutEffect(() => {
        ref.current?.style.setProperty('--actor-tip', `${tip}%`);
    }, [ref, tip]);
    return (
        <div
            ref={ref}
            id={`actor-details-${tile.key}`}
            className="actor-details"
            role="region"
            aria-label={tile.unseen ? 'Not seen yet' : `${tile.name}, details`}
        >
            {tile.unseen ? (
                <p className="actor-unseen">
                    <UnseenMark />
                    <RevealButton revealKey={spoilerKey.actor(tile.key)} />
                </p>
            ) : (
                <ActorFactsCard
                    actor={tile.key}
                    facts={tile.facts}
                    picture={tile.picture}
                    mark={tile.mark}
                    state={state}
                />
            )}
        </div>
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
            data-tile={t.key}
            className={`guide-entry actor-entry actor-tile is-${t.mark} ${isOpen ? 'is-open' : ''}`}
        >
            <button
                type="button"
                className="actor-tile-btn"
                aria-expanded={isOpen}
                aria-controls={isOpen ? `actor-details-${t.key}` : undefined}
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
                {!t.unseen && <span className="actor-tile-name">{t.name}</span>}
                {showMark && !t.unseen && <StatusMark status={t.mark} kind="actor" />}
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
    const before = useRef<{ key: string; top: number } | null>(null);
    const openIndex = tiles.findIndex(t => t.key === openKey);
    const open = openIndex >= 0 ? tiles[openIndex] : undefined;
    const after = open ? detailsAfter(openIndex, columns, tiles.length) : -1;

    /* the tap closed or moved details above the tapped picture: scroll by how far it moved */
    useLayoutEffect(() => {
        const was = before.current;
        before.current = null;
        if (!was) return;
        const tilesNow = grid.current?.querySelectorAll('[data-tile]') ?? [];
        const el = [...tilesNow].find(n => n.getAttribute('data-tile') === was.key);
        if (el) keepInPlace(el, was.top);
    }, [openKey]);

    const buttons = () => [
        ...(grid.current?.querySelectorAll<HTMLElement>('.actor-tile-btn') ?? []),
    ];
    const tap = (tile: GridTile, el: HTMLElement) => {
        before.current = {
            key: tile.key,
            top: (el.closest('[data-tile]') ?? el).getBoundingClientRect().top,
        };
        onOpen(openKey === tile.key ? null : tile.key);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const list = buttons();
        const at = list.findIndex(b => b === e.target);
        if (e.key === 'Escape' && open) {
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
                <Fragment key={t.key}>
                    <Tile tile={t} isOpen={t.key === openKey} showMark={showMark} onTap={tap} />
                    {open && i === after && (
                        <Details
                            key={`details-${open.key}`}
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
