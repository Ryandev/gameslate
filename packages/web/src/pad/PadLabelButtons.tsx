import { buttonSummary } from '@gameslate/sdk';
import type { CSSProperties } from 'react';
import { PadGlyph } from './PadShapes.js';
import { labelName, type PadLabel } from './padLabels.js';
import type { LabelPlace } from './padLayout.js';

/* A button's words: beside the pad on an iPad (a label at the end of its line), in a list under it
 * on a phone (a row led by the button's own letter or shape). Either is a real button, so the
 * keyboard and a screen reader reach each (PADREF-02, PADREF-10), and says its plain use and its
 * count (PADREF-06). */

interface Props {
    label: PadLabel;
    /** the tapped one: lit. Another tapped: faded, still readable (>= 4.5:1) */
    state: 'lit' | 'faded' | 'rest';
    onTap: () => void;
}

function Words({ label }: { label: PadLabel }) {
    const { count, plain } = buttonSummary(label.uses);
    return (
        <>
            <span className="pad-label-name">{labelName(label)}</span>
            <span className="pad-label-text">{plain?.text}</span>
            {count > 1 && <span className="pad-label-more">+{count - 1} more</span>}
        </>
    );
}

const spoken = (label: PadLabel) => {
    const { count, plain } = buttonSummary(label.uses);
    return `${labelName(label)}: ${plain?.text ?? ''}${count > 1 ? `, ${count} uses` : ''}`;
};

export function PadLabelButton({ label, place, state, onTap }: Props & { place: LabelPlace }) {
    const style: CSSProperties = {
        left: place.box.x,
        top: place.box.y,
        width: place.box.w,
        height: place.box.h,
    };
    return (
        <button
            type="button"
            className={`pad-label is-${place.side} align-${place.align} is-${state}`}
            style={style}
            data-label={label.key}
            aria-pressed={state === 'lit'}
            aria-label={spoken(label)}
            onClick={onTap}
        >
            <span className="pad-label-words">
                <Words label={label} />
            </span>
        </button>
    );
}

export function PadRow({ label, state, onTap }: Props) {
    return (
        <button
            type="button"
            className={`pad-row is-${state}`}
            data-label={label.key}
            aria-pressed={state === 'lit'}
            aria-label={spoken(label)}
            onClick={onTap}
        >
            <span className="pad-row-glyph">
                {label.buttons[0] && <PadGlyph button={label.buttons[0]} />}
            </span>
            <span className="pad-row-words">
                <Words label={label} />
            </span>
        </button>
    );
}
