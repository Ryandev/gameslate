import type { ReactNode } from 'react';

/** An objective's number in a gold square: the same mark on its pin and its Missions row
 * (MAP-510). A picture only: the words beside it, or the pin's name, say the number. */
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
