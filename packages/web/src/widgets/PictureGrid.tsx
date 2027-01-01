import { Fragment, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { useGridColumns } from '../hooks/useGridColumns.js';
import type { ActorMark } from './ActorFactsCard.js';
import { arrowTarget, detailsAfter, tipPercent } from './actorGridLayout.js';
import { StatusMark } from './GuideBits.js';
import { UnseenMark } from './Spoilers.js';
import { useKeepInPlace } from './RowDetails.js';

/*
 * QUEST-80 to QUEST-86: pictures in a grid with the name beneath, as many columns as fit. The
 * details of the tapped one open as a full-width row of the grid right under the tapped picture's
 * row, pushing the rows below down, with a mark pointing at the picture; the same picture closes
 * them, another moves them, and the tapped picture stays where it was. The enemy list and the
 * manual's lists (REFMAN-31) are both drawn by this one grid; each says what opens.
 */

export interface PictureTile {
    key: string;
    name: string;
    mark: ActorMark;
    /** the built picture's URL; none draws the name alone */
    picture: string | null;
    /** held back by the spoiler level: a "?" with no name, its Reveal in what opens (QUEST-87) */
    unseen?: boolean;
    /** its place in the list, drawn on the tile where a list is numbered (REFMAN-31) */
    number?: number;
    /**
     * What reaches the DOM (data-*, id, aria-*): the key may be a name's slug, so a held-back one
     * gets an opaque one by place instead, never the name (QUEST-89).
     */
    dom: string;
    /** drawn in place of the picture and its frame (a step's own picture, MISSIONS-45) */
    art?: ReactNode;
    /** drawn on the tile's top right corner (a step's tick, MISSIONS-45) */
    badge?: ReactNode;
    /** more classes on the tile (the next step's outline) */
    className?: string;
    /** a tap goes here in place of opening details: what they would say is already on the page
     * (the walkthrough's next step, MISSIONS-53) */
    goTo?: () => void;
}

/* a letter's width in ems in the app's body font, by kind and a little over */
const NARROW_LETTER_EM = 0.38;
const WIDE_LETTER_EM = 0.9;
const LETTER_EM = 0.64;

const letterEm = (letter: string): number => {
    if (/[fijlrtI1'’]/.test(letter)) return NARROW_LETTER_EM;
    return /[mwMWOQ]/.test(letter) ? WIDE_LETTER_EM : LETTER_EM;
};

/** About how wide the name's widest word is, in ems. */
export const widestWordEm = (name: string): number =>
    Math.max(...name.split(/[\s-]+/).map(word => [...word].reduce((em, l) => em + letterEm(l), 0)));

/** For the stylesheet: the manual's phone tiles draw a name small enough for its widest word (REFMAN-43). */
const nameStyle = (name: string): CSSProperties & Record<'--word-em', string> => ({
    '--word-em': widestWordEm(name).toFixed(2),
});

function Tile({
    tile: t,
    isOpen,
    showMark,
    markKind,
    onTap,
}: {
    tile: PictureTile;
    isOpen: boolean;
    showMark: boolean;
    markKind: 'actor' | 'item';
    onTap: (tile: PictureTile, el: HTMLElement) => void;
}) {
    return (
        <div
            data-tile={t.dom}
            className={`guide-entry actor-entry actor-tile is-${t.mark} ${isOpen ? 'is-open' : ''} ${t.className ?? ''}`}
        >
            <button
                type="button"
                className="actor-tile-btn"
                aria-expanded={t.goTo ? undefined : isOpen}
                aria-controls={isOpen ? `actor-details-${t.dom}` : undefined}
                onClick={e => onTap(t, e.currentTarget)}
            >
                {t.number !== undefined && <span className="tile-number">{t.number}</span>}
                {t.art !== undefined ? (
                    t.art
                ) : t.unseen ? (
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
                {t.badge && <span className="actor-tile-badge">{t.badge}</span>}
                {!t.unseen && (
                    <span className="actor-tile-label">
                        <span className="actor-tile-name" title={t.name} style={nameStyle(t.name)}>
                            {t.name}
                        </span>
                        {showMark && t.mark !== 'named' && (
                            <StatusMark status={t.mark} kind={markKind} />
                        )}
                    </span>
                )}
            </button>
        </div>
    );
}

export function PictureGrid<T extends PictureTile>({
    tiles,
    openKey,
    onOpen,
    showMark,
    markKind = 'actor',
    details,
    className = '',
}: {
    tiles: readonly T[];
    openKey: string | null;
    onOpen: (key: string | null) => void;
    /** false when no entry of the section has a record: the section's title says it once */
    showMark: boolean;
    markKind?: 'actor' | 'item';
    /** what opens under the tapped picture's row, `tip` percent across to point at it */
    details: (tile: T, tip: number) => ReactNode;
    /** more classes on the grid (the walkthrough's four across) */
    className?: string;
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
    const tap = (tile: PictureTile, el: HTMLElement) => {
        if (tile.goTo) {
            tile.goTo();
            return;
        }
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
        <div ref={grid} className={`actor-grid ${className}`} onKeyDown={onKeyDown}>
            {tiles.map((t, i) => (
                <Fragment key={t.dom}>
                    <Tile
                        tile={t}
                        isOpen={t.key === openKey}
                        showMark={showMark}
                        markKind={markKind}
                        onTap={tap}
                    />
                    {open && i === after && details(open, tipPercent(openIndex, columns))}
                </Fragment>
            ))}
        </div>
    );
}
