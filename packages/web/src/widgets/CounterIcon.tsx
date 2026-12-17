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
 * keeps its label beside it: a phone has no hover to show the value's title (ITEMS-46). Plugin
 * text, shown on the page only. A span: the card may be a button.
 */
export function CounterPackReason(props: { reason: string }) {
    return <span className="counter-pack-reason">{props.reason}</span>;
}
