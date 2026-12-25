import { PADS, buttonSummary, type PadId, type PadUse } from '@gameslate/sdk';
import { forwardRef } from 'react';
import { PadGlyph } from './PadShapes.js';
import { Sequence } from '../widgets/EntryDetails.js';
import { conditionOf, pressOf } from './padPhrase.js';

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
}

/** A use's needs: its items (a name or "?", never an id) and its plain needs (PADREF-41, 42). */
function UseNeeds({ use, needName }: { use: PadUse; needName: BoxProps['needName'] }) {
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
                    <span key={i} className="pad-chip pad-need">
                        {name}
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

/** What a use is done with: a motion as arrows, then the press, then its other words. */
function UseWhen({ pad, use }: { pad: PadId; use: PadUse }) {
    const words = conditionOf(pad, use);
    if (use.sequence === undefined) return <span className="pad-use-when">{words}</span>;
    return (
        <span className="pad-use-when">
            <Sequence steps={[...use.sequence]} />
            <span className="pad-use-press">{pressOf(pad, use)}</span>
            {words !== 'By itself' && <span className="pad-use-words">{words}</span>}
        </span>
    );
}

export const PadUseBox = forwardRef<HTMLElement, BoxProps>(function PadUseBox(
    { pad, buttons, byButton, needName },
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
                                    <UseWhen pad={pad} use={u} />
                                    <span className="pad-use-what">
                                        <span className="pad-use-text">{u.text}</span>
                                        <span className="pad-use-detail">{u.detail}</span>
                                        <UseNeeds use={u} needName={needName} />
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
