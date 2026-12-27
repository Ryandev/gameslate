import type { ReactNode } from 'react';

/** An objective's number in a gold square: the same mark on its pin and its Missions row
 * (MAP-512). A picture only, never read out: whoever draws it gives a screen reader the whole
 * label, number included (MAP-515). */
export function NumberSquare(props: {
    number: string;
    className?: string;
    /** a pin's done tick */
    children?: ReactNode;
}) {
    return (
        <span
            className={`number-square${props.className ? ` ${props.className}` : ''}`}
            aria-hidden="true"
        >
            {props.number}
            {props.children}
        </span>
    );
}
