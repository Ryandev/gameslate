import { IconArrowRight } from '../icons.js';
import { splitExitName } from './exitName.js';
import {
    NEXT_BREAK_CLASS,
    NEXT_COLON_CLASS,
    NEXT_FIRST_CLASS,
    NEXT_NAME_CLASS,
    NEXT_SECOND_CLASS,
    NEXT_WORD_CLASS,
    splitName,
    type NextPin,
} from './next-pin.js';

/** The arrow on the corner of an exit that opens a map (MAP-560). */
export function OpensMapBadge() {
    return (
        <span className="opens-map-badge" aria-hidden="true">
            <IconArrowRight size={9} />
        </span>
    );
}

/* A pin's name; an exit that opens a map has its "Exit to " in a span the label pass may drop, to
 * leave the place alone where the whole has no room (MAP-561). The words read the same whole. */
export function PinName({ name, opens }: { name: string; opens: boolean }) {
    const parts = opens ? splitExitName(name) : undefined;
    if (!parts) return <>{name}</>;
    /* the place in two halves for the two-line form (MAP-563), which reads the same whole */
    const halves = splitName(parts.place);
    return (
        <>
            <span className="exit-to">{parts.to}</span>
            {halves ? (
                <>
                    <span className="exit-first">{halves[0]}</span>
                    <span className="exit-br"> </span>
                    <span className="exit-second">{halves[1]}</span>
                </>
            ) : (
                parts.place
            )}
        </>
    );
}

/* "Next: <name>" in parts, so the label pass can show the name alone or "Next" alone where the
 * whole has no room (MAP-426); a "?" goal is "Next" alone. The words read as `nextLabel` says. */
export function NextWords({ name, next }: { name: string; next: NextPin }) {
    if (next === 'unnamed') return <>Next</>;
    const halves = splitName(name);
    return (
        <>
            <span className={NEXT_WORD_CLASS}>Next</span>
            <span className={NEXT_COLON_CLASS}>: </span>
            <span className={NEXT_NAME_CLASS}>
                {halves ? (
                    <>
                        <span className={NEXT_FIRST_CLASS}>{halves[0]}</span>
                        <span className={NEXT_BREAK_CLASS}> </span>
                        <span className={NEXT_SECOND_CLASS}>{halves[1]}</span>
                    </>
                ) : (
                    name
                )}
            </span>
        </>
    );
}
