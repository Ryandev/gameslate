/** A counter's icon, in the card's top row. */
export function CounterIcon(props: { src: string | null; muted?: boolean }) {
    if (!props.src) return null;
    return (
        <img
            src={props.src}
            alt=""
            className={`counter-hd-icon ${props.muted ? 'is-muted' : ''}`}
            loading="lazy"
        />
    );
}

/**
 * A counter's label, and on a card that opens a checklist the arrow, in a box as wide as the icon
 * above it: so the arrow sits in the label's row, centred under the icon (ITEMS-13).
 */
export function CounterLabelRow(props: { label: string; opens: boolean }) {
    return (
        <div className="counter-bottom-row">
            <div className="counter-lbl">{props.label}</div>
            {props.opens && (
                <span className="counter-chev-slot" aria-hidden="true">
                    <span className="counter-chev" />
                </span>
            )}
        </div>
    );
}

/**
 * Why a counter says "Pack error", on a line of its own at the foot of the card, so the value
 * keeps its label beside it: a phone has no hover to show the value's title (ITEMS-46). The
 * fault alone: the card's label names the counter. Plugin text, shown on the page only. A span:
 * the card may be a button.
 */
export function CounterPackReason(props: { id: string; fault: string }) {
    return (
        <span id={props.id} className="counter-pack-reason">
            {props.fault}
        </span>
    );
}

/**
 * The ids a card's "Pack error" and its reason line take. A card that opens a checklist is a
 * button named by its `aria-label`, which hides the text inside it, so a screen reader reads
 * them only as the button's description (ITEMS-46).
 */
export function packErrorIds(cardId: string) {
    const ids = { value: `${cardId}-value`, reason: `${cardId}-reason` };
    return { ...ids, describedBy: `${ids.value} ${ids.reason}` };
}
