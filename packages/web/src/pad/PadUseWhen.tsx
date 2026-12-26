import { PADS, type PadId, type PadUse } from '@gameslate/sdk';
import { Fragment } from 'react';
import { Sequence } from '../widgets/EntryDetails.js';
import { PadGlyph } from './PadShapes.js';
import { captionOf, heldThrough, pressedTwice, spokenOf } from './padPhrase.js';

/* The left column of a use in the box: the buttons' own pictures, never their names in words, and a
 * small caption (PADREF-56 to PADREF-58): a motion as arrows, then the press (doubled for a second
 * press), "+" and what is held (a held D-pad as the arrow of its `withDirection`, the whole D-pad's
 * picture where the row names none). Words are for a screen reader, on the cell. */

const GLYPH_PX = 26;

/** Pictures of `ids`: "/" between them when any one does it (`buttons`), "+" when all are held
 * together (`with`, PADREF-80). */
function Pictures({
    pad,
    ids,
    all = false,
}: {
    pad: PadId;
    ids: readonly string[];
    all?: boolean;
}) {
    const buttons = PADS[pad].buttons.filter(b => ids.includes(b.id));
    return buttons.map((b, i) =>
        all ? (
            /* the "+" and the picture after it never part across a line (PADREF-85) */
            <span key={b.id} className="pad-held-one">
                <span className="pad-plus">+</span>
                <PadGlyph button={b} px={GLYPH_PX} />
            </span>
        ) : (
            <Fragment key={b.id}>
                {i > 0 && <span className="pad-or">/</span>}
                <PadGlyph button={b} px={GLYPH_PX} />
            </Fragment>
        ),
    );
}

/** The press itself: a D-pad the row gives a direction (a move that presses the D-pad by itself,
 * PADREF-82) is that direction's arrow, the other buttons their pictures. */
function Press({ pad, use }: { pad: PadId; use: PadUse }) {
    const arrow = use.withDirection !== undefined && use.buttons.includes('dpad');
    const others = use.buttons.filter(id => !(arrow && id === 'dpad'));
    return (
        <span className="pad-use-press">
            {arrow && use.withDirection !== undefined && (
                <Sequence steps={[use.withDirection]} label="direction" />
            )}
            <Pictures pad={pad} ids={others} />
        </span>
    );
}

/** What is held: the D-pad as its direction's arrow when the row names one, else as pictures. */
function Held({ pad, use }: { pad: PadId; use: PadUse }) {
    const others = use.with.filter(id => id !== 'dpad' || use.withDirection === undefined);
    return (
        <>
            {use.withDirection !== undefined && use.with.includes('dpad') && (
                <span className="pad-held-one">
                    <span className="pad-plus">+</span>
                    <Sequence steps={[use.withDirection]} label="held direction" />
                </span>
            )}
            <Pictures pad={pad} ids={others} all />
        </>
    );
}

export function PadUseWhen({ pad, use }: { pad: PadId; use: PadUse }) {
    const caption = captionOf(use);
    const press = <Press pad={pad} use={use} />;
    const motion = use.sequence !== undefined ? <Sequence steps={[...use.sequence]} /> : null;
    const together = use.with.length > 0;
    return (
        <span className="pad-use-when" role="group" aria-label={spokenOf(pad, use)}>
            <span className="pad-use-pictures">
                {/* a motion made while a button is held: the held press first (PADREF-68) */}
                {!heldThrough(use) && motion}
                {/* the press and what is held with it never part across a line, so no line starts
                    or ends with a "+" (PADREF-69, PADREF-85) */}
                <span className="pad-lead">
                    {press}
                    {pressedTwice(use) && press}
                    {!heldThrough(use) && together && <Held pad={pad} use={use} />}
                </span>
                {heldThrough(use) && motion}
                {heldThrough(use) && together && <Held pad={pad} use={use} />}
            </span>
            {caption !== null && <span className="pad-use-cap">{caption}</span>}
        </span>
    );
}
