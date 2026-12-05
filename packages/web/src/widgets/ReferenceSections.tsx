import type {
    EvaluationContext,
    GameState,
    ReferenceEntry,
    ReferenceSection,
} from '@gameslate/sdk';
import { getReferenceVisibility } from '@gameslate/sdk';
import { useState } from 'react';
import { IconNoteBadge } from '../icons.js';

type Note = 'A' | 'up' | 'down' | 'left' | 'right';
const NOTES: Record<string, Note> = {
    a: 'A',
    up: 'up',
    down: 'down',
    left: 'left',
    right: 'right',
};

export interface ReferenceSectionsProps {
    sections: ReferenceSection[];
    state: GameState | null;
    ctx: EvaluationContext;
    /** open/closed per section id (persisted by the caller) */
    isOpen: (section: ReferenceSection) => boolean;
    onToggle: (section: ReferenceSection, open: boolean) => void;
}

function Sequence({ steps }: { steps: string[] }) {
    return (
        <div className="mm-song-notes" aria-label="sequence">
            {steps.map((s, i) => {
                const note = NOTES[s.toLowerCase()];
                return note ? (
                    <IconNoteBadge key={i} note={note} size={19} />
                ) : (
                    <span key={i}>{s}</span>
                );
            })}
        </div>
    );
}

function EntryCard({ entry, hidden }: { entry: ReferenceEntry; hidden: boolean }) {
    return (
        <div className={`mm-song-card ${hidden ? 'is-unlearned' : ''}`}>
            <div className="mm-song-top">
                <div className="mm-song-title-wrap">
                    <span className="mm-song-name">{entry.title}</span>
                    {hidden && <span className="bomber-badge is-muted-pill">Not yet</span>}
                    {entry.badge && (
                        <span className="bomber-badge is-soon-pill">{entry.badge}</span>
                    )}
                </div>
                {entry.sequence && <Sequence steps={entry.sequence} />}
            </div>
            {entry.notes?.map(n => (
                <p key={n} className="mm-song-effect">
                    {n}
                </p>
            ))}
            {entry.rows && (
                <div className="quickref-rows">
                    {entry.rows.map(r => (
                        <div key={r.label} className="quickref-row-item">
                            <span className="quickref-row-lbl">{r.label}</span>
                            <p className="quickref-row-detail">{r.detail}</p>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

function SectionBody({
    section,
    state,
    ctx,
}: {
    section: ReferenceSection;
    state: GameState | null;
    ctx: EvaluationContext;
}) {
    const [showAll, setShowAll] = useState(false);
    const views = section.entries.map(e => ({
        entry: e,
        visibility: state ? getReferenceVisibility(e, state, ctx) : 'unknown',
    }));
    const gated = section.entries.some(e => e.revealWhen);
    const revealed = views.filter(v => v.visibility !== 'hidden').length;
    const shown = showAll || !gated ? views : views.filter(v => v.visibility !== 'hidden');
    return (
        <div className="ref-acc-body">
            {gated && (
                <div className="quickref-filter-bar">
                    <span className="quickref-count-label">
                        {revealed} of {views.length} unlocked
                    </span>
                    <div className="depth-pills" role="tablist" aria-label="Filter">
                        <button
                            type="button"
                            className={`d-pill ${!showAll ? 'active' : ''}`}
                            onClick={() => setShowAll(false)}
                        >
                            Unlocked
                        </button>
                        <button
                            type="button"
                            className={`d-pill ${showAll ? 'active' : ''}`}
                            onClick={() => setShowAll(true)}
                        >
                            All {views.length}
                        </button>
                    </div>
                </div>
            )}
            {shown.length === 0 && (
                <p className="empty-note">Nothing unlocked yet. Tap “All” to preview.</p>
            )}
            <div className="mm-song-list">
                {shown.map(v => (
                    <EntryCard
                        key={v.entry.id}
                        entry={v.entry}
                        hidden={v.visibility === 'hidden'}
                    />
                ))}
            </div>
        </div>
    );
}

/** Quick Reference: one collapsible section per catalogue reference section, any number of them. */
export function ReferenceSections({
    sections,
    state,
    ctx,
    isOpen,
    onToggle,
}: ReferenceSectionsProps) {
    return (
        <>
            {sections.map(sec => {
                const open = isOpen(sec);
                const badge = sec.badge ?? countBadge(sec, state, ctx);
                return (
                    <section key={sec.id} className={`ref-acc ${open ? 'is-open' : ''}`}>
                        <button
                            type="button"
                            className="ref-acc-head"
                            aria-expanded={open}
                            aria-controls={`ref-acc-${sec.id}`}
                            onClick={() => onToggle(sec, open)}
                        >
                            <span className="ref-acc-title">{sec.title}</span>
                            {badge && <span className="ref-acc-badge">{badge}</span>}
                            <span className="ref-acc-chev" aria-hidden="true" />
                        </button>
                        {open && (
                            <div id={`ref-acc-${sec.id}`}>
                                <SectionBody section={sec} state={state} ctx={ctx} />
                            </div>
                        )}
                    </section>
                );
            })}
        </>
    );
}

function countBadge(
    sec: ReferenceSection,
    state: GameState | null,
    ctx: EvaluationContext,
): string | null {
    if (!state || !sec.entries.some(e => e.revealWhen)) return null;
    const revealed = sec.entries.filter(
        e => getReferenceVisibility(e, state, ctx) === 'revealed',
    ).length;
    return `${revealed}/${sec.entries.length}`;
}
