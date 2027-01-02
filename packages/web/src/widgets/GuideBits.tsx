import type { EvaluationContext, GameState, GuideStatus, ReferenceEntry } from '@mabelguide/sdk';
import { AskOnly } from '../chat/canAsk.js';
import { evaluate } from '@mabelguide/sdk';
import type { GuideContext } from '../prompt/guide-context.js';
import { entryIconSrc } from '../prompt/guide-context.js';
import { IconChat, IconRoute, IconUnknown } from '../icons.js';

/* Small pieces the Reference rows and the Walkthrough share. */

/** The item's in-game icon, or nothing (a row without it still reads by its name). */
export function ItemIcon({
    guide,
    itemId,
    size = 28,
}: {
    guide: GuideContext;
    itemId: string;
    size?: number;
}) {
    return <IconImg src={guide.iconFor(itemId)} size={size} />;
}

/** A Ref entry's picture, its item's or its own icon (QUEST-08), or nothing. */
export function EntryIcon(props: {
    guide: GuideContext;
    entry: Pick<ReferenceEntry, 'item' | 'icon'>;
    size?: number;
}) {
    return <IconImg src={entryIconSrc(props.guide, props.entry)} size={props.size ?? 28} />;
}

function IconImg({ src, size }: { src: string | null; size: number }) {
    if (!src) return null;
    return (
        <img
            className="guide-icon"
            src={src}
            alt=""
            width={size}
            height={size}
            loading="lazy"
            decoding="async"
        />
    );
}

const STATUS_TEXT: Record<
    'item' | 'secret' | 'step' | 'actor',
    Record<'done' | 'not_done', string>
> = {
    item: { done: 'Have', not_done: 'Not yet' },
    actor: { done: 'Met', not_done: 'Not met yet' },
    secret: { done: 'Found', not_done: 'Missing' },
    step: { done: 'Done', not_done: 'To do' },
};

/**
 * An item's or secret's state as a mark: a green tick once held or found, an empty ring until
 * then (its words for screen readers), and the unknown mark while it isn't read: a ring would
 * claim "not yet".
 */
export function StatusMark({
    status,
    kind,
}: {
    status: GuideStatus;
    kind: 'item' | 'secret' | 'step' | 'actor';
}) {
    if (status === 'untracked') return <UnknownMark />;
    return (
        <span
            className={`guide-mark is-${status}`}
            role="img"
            aria-label={STATUS_TEXT[kind][status]}
        >
            {status === 'done' ? '✓' : ''}
        </span>
    );
}

/**
 * "Not tracked" as the one generic picture, never words (docs/game-skins.md, design rules): a
 * question mark in a dashed ring, in the quiet ink. It stands for unknown, never missing; its
 * name is said to screen readers, and is no tooltip: a phone cannot hover (SETTINGS-164).
 */
export function UnknownMark({ size, className }: { size?: number; className?: string }) {
    /* with no size it is a row's mark, in the same 22 px column as the tick and the ring */
    const classes = ['unknown-mark', size === undefined && 'is-mark', className].filter(Boolean);
    return (
        <span className={classes.join(' ')} role="img" aria-label="Not tracked">
            <IconUnknown size={size ?? 18} />
        </span>
    );
}

/** "10/19 · 2" and the unknown mark: a count whose unread part is said by the picture (ITEMS-25,
 * ITEMS-30) */
export function InlineUnknownCount({ count, untracked }: { count: string; untracked: number }) {
    if (untracked === 0) return <span>{count}</span>;
    return (
        <span className="kicker-count">
            {`${count} · ${untracked} `}
            <UnknownMark size={14} />
        </span>
    );
}

/** A tick for something done (a mission, a step), its words for screen readers. */
export function DoneMark({ label = 'Done' }: { label?: string }) {
    return (
        <span className="guide-mark is-done" role="img" aria-label={label}>
            ✓
        </span>
    );
}

/* unknown stays unknown: an unread inventory neither strikes a need through nor claims it's missing */
function itemStatus(itemId: string, state: GameState | null, ctx: EvaluationContext): GuideStatus {
    if (!state) return 'untracked';
    const r = evaluate({ has: itemId }, state, ctx);
    if (r === 'met') return 'done';
    return r === 'unmet' ? 'not_done' : 'untracked';
}

/**
 * The needs a step's card lists (MISSIONS-78): a step not done lists them all; a finished one only
 * those held now, for the player may have got past it another way and never met the rest.
 */
export function stepNeeds(
    needs: readonly string[],
    done: boolean,
    state: GameState | null,
    ctx: EvaluationContext,
): readonly string[] {
    if (!done) return needs;
    return needs.filter(id => itemStatus(id, state, ctx) === 'done');
}

interface NeedsProps {
    guide: GuideContext;
    needs: readonly string[];
    state: GameState | null;
    ctx: EvaluationContext;
}

/** Each needed item's icon and name, greyed until the player has it and ticked once they do. */
export function NeedItems({ guide, needs, state, ctx }: NeedsProps) {
    return needs.map(id => (
        <span key={id} className={`guide-need is-${itemStatus(id, state, ctx)}`}>
            <ItemIcon guide={guide} itemId={id} size={18} />
            {guide.itemLabel(id)}
        </span>
    ));
}

/** "Needs:" and the items it names. */
export function NeedsLine(props: NeedsProps) {
    if (props.needs.length === 0) return null;
    return (
        <p className="guide-needs">
            <span className="guide-needs-lbl">Needs</span>
            <NeedItems {...props} />
        </p>
    );
}

/** Route to the pin when it's on this map; open its area's map when that may be opened; else name the area. */
export function PinAction({
    guide,
    pinId,
    locationId,
    onOtherArea,
}: {
    guide: GuideContext;
    pinId: string | undefined;
    locationId: string | undefined;
    /** ITEMS-79: a sheet shuts itself as the other area's map opens, as it does for a pin here */
    onOtherArea?: () => void;
}) {
    if (!pinId) return null;
    const lm = guide.pinHere(pinId, locationId);
    if (lm) {
        return (
            <button type="button" className="guide-act" onClick={() => guide.routeTo(lm)}>
                <IconRoute size={13} /> Show on map
            </button>
        );
    }
    /* here, but not on this map (not built, or not extracted): pointing at where they stand helps no one */
    if (!locationId || guide.isHere(locationId)) return null;
    /* ITEMS-75: another area the player may open, with the pin on its map: the button opens it */
    const open = guide.otherArea?.(pinId, locationId);
    if (open) return <ShowOnMap onClick={() => (onOtherArea?.(), open())} />;
    /* ITEMS-102: the pin has a stand-in on another map: route to it where it is shown, open its map
     * where that may be, else the words name that map, not the step's place */
    const ring = guide.ringPin?.(pinId, locationId);
    if (ring?.here) return <ShowOnMap onClick={() => guide.routeTo(ring.lm)} />;
    const openRing = ring?.open;
    if (openRing) return <ShowOnMap onClick={() => (onOtherArea?.(), openRing())} />;
    const where = guide.locationName(ring ? ring.placeId : locationId);
    return where ? <span className="guide-where">On the map in {where}</span> : null;
}

function ShowOnMap({ onClick }: { onClick: () => void }) {
    return (
        <button type="button" className="guide-act" onClick={onClick}>
            <IconRoute size={13} /> Show on map
        </button>
    );
}

/** "Ask about this": drawn only while the chat can be asked (CHAT-13), here and for every page that uses it. */
export function AskAction({ guide, prompt }: { guide: GuideContext; prompt: string }) {
    return (
        <AskOnly>
            <button type="button" className="guide-act" onClick={() => guide.ask(prompt)}>
                <IconChat size={13} /> Ask about this
            </button>
        </AskOnly>
    );
}
