import {
    padSets,
    padTapTargets,
    padUses,
    type PadSet,
    type ReferenceEntry,
    type ReferenceSection,
    type SpoilerView,
} from '@gameslate/sdk';
import { useEffect, useRef, useState } from 'react';
import { PadDrawing } from './PadDrawing.js';
import { PadLabelButton, PadRow } from './PadLabelButtons.js';
import { PadUseBox } from './PadUseBox.js';
import { padLabels } from './padLabels.js';
import { figureWidth, padLayout } from './padLayout.js';
import { useMeasuredWidth } from './useMeasuredWidth.js';

/* A Ref section's pad (docs/specs/pad-ref.md, #537): the drawing, the box of what a tapped button
 * does right under it, on a phone the list of buttons under that, and above all a switch when the
 * section has several sets of moves (PADREF-08). */

/** a phone's pad runs past the card's padding, so it keeps its size on 360 px (PADREF-05) */
const BLEED = 12;

interface BoardProps {
    section: ReferenceSection;
    /** each entry's spoiler view as the page works it out: only `shown` rows count (PADREF-07) */
    view: (entry: ReferenceEntry) => SpoilerView;
    /** the drawing's width in px; measured when not given (tests give it) */
    width?: number;
}

function SetView({ set, view, width }: { set: PadSet; view: BoardProps['view']; width: number }) {
    const [picked, setPicked] = useState<string | null>(null);
    const box = useRef<HTMLElement>(null);
    const { byButton } = padUses(set.pad, set.entries, view);
    const targets = padTapTargets(set.pad, byButton);
    /* a button whose uses went away (the level changed) is no longer tapped */
    const open = targets.find(t => t.id === picked && t.tappable);
    const labels = padLabels(set.pad, byButton);
    const layout = padLayout(set.pad, labels, width);
    const doing = new Set([...byButton].filter(([, u]) => u.length > 0).map(([id]) => id));
    const stateOf = (target: string) =>
        open === undefined ? 'rest' : open.id === target ? 'lit' : 'faded';
    const tap = (id: string) => setPicked(id === picked ? null : id);
    const openId = open?.id;
    useEffect(() => {
        const el = box.current;
        if (openId !== undefined && el && typeof el.scrollIntoView === 'function')
            el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, [openId]);
    return (
        <div className={`pad-set is-${layout.mode}`}>
            <div className="pad-figure" style={{ width: layout.width, height: layout.height }}>
                <PadDrawing
                    pad={set.pad}
                    layout={layout}
                    doing={doing}
                    lit={new Set(open?.buttons)}
                    litLabels={new Set(labels.filter(l => l.target === open?.id).map(l => l.key))}
                    tappable={new Set(targets.filter(t => t.tappable).map(t => t.id))}
                    onTap={tap}
                />
                {layout.labels.map(place => {
                    const label = labels.find(l => l.key === place.key);
                    return label ? (
                        <PadLabelButton
                            key={place.key}
                            label={label}
                            place={place}
                            state={stateOf(label.target)}
                            onTap={() => tap(label.target)}
                        />
                    ) : null;
                })}
            </div>
            {open && (
                <PadUseBox ref={box} pad={set.pad} buttons={open.buttons} byButton={byButton} />
            )}
            {layout.mode === 'narrow' && labels.length > 0 && (
                <div className="pad-rows">
                    {labels.map(label => (
                        <PadRow
                            key={label.key}
                            label={label}
                            state={stateOf(label.target)}
                            onTap={() => tap(label.target)}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}

/** The pad of a section, or nothing where it names none (PADREF-18, PADREF-25). */
export function PadBoard({ section, view, width }: BoardProps) {
    /* a set the level withholds (its own entry, or all its rows) is no set: no switch for it,
     * no title, and no pad drawn with every button faint (PADREF-07, PADREF-08) */
    const sets = padSets(section).filter(
        s =>
            padUses(s.pad, s.entries, view).uses.length > 0 &&
            section.entries.every(e => e.id !== s.id || view(e) === 'shown'),
    );
    const [setId, setSetId] = useState<string | null>(null);
    const [measureRef, measured] = useMeasuredWidth<HTMLDivElement>();
    const set = sets.find(s => s.id === setId) ?? sets[0];
    if (set === undefined) return null;
    const titleOf = (s: PadSet) => section.entries.find(e => e.id === s.id)?.title ?? s.id;
    const w = width ?? measured;
    return (
        <div className="pad-board" ref={measureRef}>
            {sets.length > 1 && (
                <div className="pad-switch" role="group" aria-label="Set of moves">
                    {sets.map(s => (
                        <button
                            key={s.id}
                            type="button"
                            className="pad-switch-btn"
                            aria-pressed={s.id === set.id}
                            onClick={() => setSetId(s.id)}
                        >
                            {titleOf(s)}
                        </button>
                    ))}
                </div>
            )}
            <SetView key={set.id} set={set} view={view} width={width ?? figureWidth(w, BLEED)} />
        </div>
    );
}
