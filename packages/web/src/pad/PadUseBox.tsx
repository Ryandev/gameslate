import { PADS, buttonSummary, type PadId, type PadUse } from '@gameslate/sdk';
import { forwardRef } from 'react';
import { PadGlyph } from './PadShapes.js';
import { conditionOf } from './padPhrase.js';

/* The box under the pad: everything a tapped button does, in one place on an iPad and a phone
 * alike (PADREF-02). A group's tap (the N64's four C) lists each of its buttons with its own
 * words. */

interface BoxProps {
    pad: PadId;
    /** the buttons tapped: one, or a group's */
    buttons: readonly string[];
    byButton: ReadonlyMap<string, readonly PadUse[]>;
}

export const PadUseBox = forwardRef<HTMLElement, BoxProps>(function PadUseBox(
    { pad, buttons, byButton },
    ref,
) {
    const shown = PADS[pad].buttons.filter(
        b => buttons.includes(b.id) && (byButton.get(b.id)?.length ?? 0) > 0,
    );
    return (
        <section
            ref={ref}
            className="pad-box"
            aria-label={`${shown.map(b => b.name).join(', ')}: what it does`}
            aria-live="polite"
            tabIndex={-1}
        >
            {shown.map(b => {
                const uses = byButton.get(b.id) ?? [];
                return (
                    <div key={b.id} className="pad-box-button">
                        <h4 className="pad-box-head">
                            <PadGlyph button={b} />
                            <span>
                                {b.name}
                                {b.layer === 'underneath' ? ', underneath' : ''}
                            </span>
                            <span className="pad-box-count">
                                {buttonSummary(uses).count === 1
                                    ? '1 use'
                                    : `${buttonSummary(uses).count} uses`}
                            </span>
                        </h4>
                        <ul className="pad-uses">
                            {uses.map((u, i) => (
                                <li key={`${u.entryId}-${u.label}-${i}`} className="pad-use">
                                    <span className="pad-use-when">{conditionOf(pad, u)}</span>
                                    <span className="pad-use-what">
                                        <span className="pad-use-text">{u.text}</span>
                                        <span className="pad-use-detail">{u.detail}</span>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                );
            })}
        </section>
    );
});
