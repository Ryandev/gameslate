/**
 * A counter's icon, with the arrow that says the card opens a checklist beside it, level with the
 * icon rather than in the card's corner (ITEMS-13).
 */
export function CounterIcon(props: { src: string | null; muted?: boolean; opens: boolean }) {
    const icon = props.src && (
        <img
            src={props.src}
            alt=""
            className={`counter-hd-icon ${props.muted ? 'is-muted' : ''}`}
            loading="lazy"
        />
    );
    if (!props.opens) return icon || null;
    return (
        <span className="counter-icon-group">
            {icon}
            <span className="counter-chev" aria-hidden="true" />
        </span>
    );
}
