import { PADS, buttonSummary, type PadId, type PadUse } from '@mabelguide/sdk';
import { forwardRef } from 'react';
import { PadGlyph } from './PadShapes.js';
import { repeatsPicture } from './padPhrase.js';
import { PadUseWhen } from './PadUseWhen.js';

/** a motion of more steps than this has the box's whole width, above the move's words */
const MOTION_LONG = 3;

/* The box under the pad: everything a tapped button does, in one place on an iPad and a phone
 * alike (PADREF-02). A group's tap (the N64's four C) lists each of its buttons with its own
 * words. */

interface BoxProps {
    pad: PadId;
    /** the buttons tapped: one, or a group's */
    buttons: readonly string[];
    byButton: ReadonlyMap<string, readonly PadUse[]>;
    /** an item need's name, or null where the level keeps it back: drawn "?" (PADREF-39) */
    needName: (itemId: string) => string | null;
    /** whether an item need is known not to be held (PADREF-100) */
    needMissing?: ((itemId: string) => boolean) | undefined;
}

/** A use's needs: its items (a name or "?", never an id) and its plain needs (PADREF-41, 42). */
function UseNeeds({
    use,
    needName,
    needMissing,
}: { use: PadUse } & Pick<BoxProps, 'needName' | 'needMissing'>) {
    if (use.needs.length === 0 && use.also.length === 0) return null;
    return (
        <span className="pad-use-needs">
            {use.needs.map((id, i) => {
                const name = needName(id);
                /* a name that is the id itself is no name (PADREF-39) */
                return name === null || name === id ? (
                    <span
                        key={i}
                        className="pad-chip pad-need is-unseen"
                        role="img"
                        aria-label="Not seen yet"
                    >
                        ?
                    </span>
                ) : (
                    <span
                        key={i}
                        className={`pad-chip pad-need${needMissing?.(id) ? ' is-missing' : ''}`}
                    >
                        {name}
                        {needMissing?.(id) && <span className="pad-need-not">not found yet</span>}
                    </span>
                );
            })}
            {use.also.map((w, i) => (
                <span key={`also-${i}`} className="pad-chip pad-also">
                    {w}
                </span>
            ))}
        </span>
    );
}

const shownButtons = (pad: PadId, buttons: readonly string[], byButton: BoxProps['byButton']) =>
    PADS[pad].buttons.filter(b => buttons.includes(b.id) && (byButton.get(b.id)?.length ?? 0) > 0);

/** What the box is called, and what a screen reader is told when it opens (PADREF-94). */
export const boxLabel = (pad: PadId, buttons: readonly string[], byButton: BoxProps['byButton']) =>
    `${shownButtons(pad, buttons, byButton)
        .map(b => b.name)
        .join(', ')}: what it does`;

export const PadUseBox = forwardRef<HTMLElement, BoxProps>(function PadUseBox(
    { pad, buttons, byButton, needName, needMissing },
    ref,
) {
    const shown = shownButtons(pad, buttons, byButton);
    return (
        <section
            ref={ref}
            className="pad-box"
            aria-label={boxLabel(pad, buttons, byButton)}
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
                                <li
                                    key={`${u.entryId}-${u.label}-${i}`}
                                    className={`pad-use${(u.sequence?.length ?? 0) > MOTION_LONG ? ' has-motion' : ''}`}
                                >
                                    <PadUseWhen pad={pad} use={u} />
                                    <span className="pad-use-what">
                                        <span className="pad-use-text">{u.text}</span>
                                        {!repeatsPicture(pad, u) && (
                                            <span className="pad-use-detail">{u.detail}</span>
                                        )}
                                        <UseNeeds
                                            use={u}
                                            needName={needName}
                                            needMissing={needMissing}
                                        />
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
