import { buttonSummary, type PadId } from '@mabelguide/sdk';
import type { CSSProperties } from 'react';
import { PadGlyph } from './PadShapes.js';
import { labelName, pictureSays, type PadLabel } from './padLabels.js';
import type { LabelPlace } from './padLayout.js';

/* A button's words: beside the pad on an iPad (a label at the end of its line), in a list under it
 * on a phone (a row led by the button's own letter or shape). Either is a real button, so the
 * keyboard and a screen reader reach each (PADREF-02, PADREF-10), and says its plain use and its
 * count (PADREF-06). The line or the picture says which button it is, so its name is only spoken
 * (PADREF-90). */

interface Props {
    label: PadLabel;
    /** the tapped one: lit. Another tapped: faded, still readable (>= 4.5:1) */
    state: 'lit' | 'faded' | 'rest';
    onTap: () => void;
}

const Pictures = ({ label, px }: { label: PadLabel; px?: number }) =>
    label.buttons.map(b => <PadGlyph key={b.id} button={b} {...(px ? { px } : {})} />);

function Words({ label, name }: { label: PadLabel; name?: string | undefined }) {
    const { count, plain } = buttonSummary(label.uses);
    return (
        <>
            {name !== undefined && <span className="pad-label-name">{name}</span>}
            <span className="pad-label-text">{plain?.text}</span>
            {count > 1 && <span className="pad-label-more">+{count - 1} more</span>}
        </>
    );
}

/** A shared label's pictures, in pixels: about two lines of its words high. */
const SHARED_PX = 24;

/** What neither the picture nor the line says of the N64's Z (PADREF-09). */
const underneath = (label: PadLabel) =>
    label.anchor.layer === 'underneath' ? 'Underneath' : undefined;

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
            aria-expanded={state === 'lit'}
            aria-label={spoken(label)}
            onClick={onTap}
        >
            <span className="pad-label-words">
                {/* one line for two buttons (the N64's C) starts at one of them: show both */}
                {label.buttons.length > 1 && (
                    <span className="pad-label-pictures">
                        <Pictures label={label} px={SHARED_PX} />
                    </span>
                )}
                <Words label={label} name={underneath(label)} />
            </span>
        </button>
    );
}

export function PadRow({ pad, label, state, onTap }: Props & { pad: PadId }) {
    const said = label.buttons.every(b => pictureSays(pad, b));
    return (
        <button
            type="button"
            className={`pad-row is-${state}`}
            data-label={label.key}
            aria-pressed={state === 'lit'}
            aria-expanded={state === 'lit'}
            aria-label={spoken(label)}
            onClick={onTap}
        >
            <span className="pad-row-glyph">
                <Pictures label={label} />
            </span>
            <span className="pad-row-words">
                <Words label={label} name={said ? underneath(label) : labelName(label)} />
            </span>
        </button>
    );
}
