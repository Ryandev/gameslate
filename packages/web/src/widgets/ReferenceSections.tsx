import type {
    EvaluationContext,
    GameState,
    ReferenceEntry,
    ReferenceSection,
} from '@gameslate/sdk';
import { getReferenceEntryStatus, getReferenceVisibility } from '@gameslate/sdk';
import { useState } from 'react';
import type { GuideContext } from '../guide-context.js';
import { IconNoteBadge } from '../icons.js';
import { AskAction, ItemIcon, NeedsLine, PinAction, StatusMark } from './GuideBits.js';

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
    guide: GuideContext;
}

interface EntryProps {
    entry: ReferenceEntry;
    hidden: boolean;
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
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

/** An entry's notes, rows and needs: what a tap opens, in Ref and on an inventory slot. */
export function EntryDetails({ entry, state, ctx, guide }: Omit<EntryProps, 'hidden'>) {
    return (
        <>
            {entry.where && <p className="entry-where">{entry.where}</p>}
            {entry.uses && (
                <ul className="entry-uses">
                    {entry.uses.map(u => (
                        <li key={u}>{u}</li>
                    ))}
                </ul>
            )}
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
            {entry.needs && <NeedsLine guide={guide} needs={entry.needs} state={state} ctx={ctx} />}
        </>
    );
}

/** A row with a summary: the summary always, the rest only once the player taps it open. */
function GuideEntryCard({ entry, hidden, state, ctx, guide }: EntryProps) {
    const [open, setOpen] = useState(false);
    const status = state ? getReferenceEntryStatus(entry, state, ctx) : 'untracked';
    const tracked = Boolean(entry.item ?? entry.done);
    return (
        <div className={`guide-entry ${hidden ? 'is-unlearned' : ''} is-${status}`}>
            <button
                type="button"
                className="guide-entry-head"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
            >
                {entry.item && <ItemIcon guide={guide} itemId={entry.item} />}
                <span className="guide-entry-text">
                    <span className="guide-entry-title">{entry.title}</span>
                    <span className="guide-entry-summary">{entry.summary}</span>
                </span>
                {tracked && <StatusMark status={status} kind={entry.item ? 'item' : 'secret'} />}
            </button>
            {open && (
                <div className="guide-entry-body">
                    <EntryDetails entry={entry} state={state} ctx={ctx} guide={guide} />
                    <div className="guide-acts">
                        <PinAction
                            guide={guide}
                            pinId={entry.pinId}
                            locationId={entry.locationId}
                        />
                        <AskAction
                            guide={guide}
                            prompt={`Tell me about ${entry.title}: what it is for, and how I get it from where I am now. Keep it short.`}
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

function EntryCard(props: EntryProps) {
    const { entry, hidden } = props;
    if (entry.summary) return <GuideEntryCard {...props} />;
    return (
        <div className={`mm-song-card ${hidden ? 'is-unlearned' : ''}`}>
            <div className="mm-song-top">
                <div className="mm-song-title-wrap">
                    {entry.item && <ItemIcon guide={props.guide} itemId={entry.item} size={22} />}
                    <span className="mm-song-name">{entry.title}</span>
                    {hidden && <span className="bomber-badge is-muted-pill">Not yet</span>}
                    {entry.badge && (
                        <span className="bomber-badge is-soon-pill">{entry.badge}</span>
                    )}
                </div>
                {entry.sequence && <Sequence steps={entry.sequence} />}
            </div>
            <EntryDetails entry={entry} state={props.state} ctx={props.ctx} guide={props.guide} />
        </div>
    );
}

function SectionBody({
    section,
    state,
    ctx,
    guide,
}: {
    section: ReferenceSection;
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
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
            {section.intro && <p className="guide-intro">{section.intro}</p>}
            <div className="mm-song-list">
                {shown.map(v => (
                    <EntryCard
                        key={v.entry.id}
                        entry={v.entry}
                        hidden={v.visibility === 'hidden'}
                        state={state}
                        ctx={ctx}
                        guide={guide}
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
    guide,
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
                                <SectionBody section={sec} state={state} ctx={ctx} guide={guide} />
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
    if (!state) return null;
    /* rows the save ticks off count what's done; else rows a condition reveals count what's open */
    const tracked = sec.entries.filter(e => e.item ?? e.done);
    if (tracked.length > 0) {
        const done = tracked.filter(e => getReferenceEntryStatus(e, state, ctx) === 'done');
        return `${done.length}/${tracked.length}`;
    }
    if (!sec.entries.some(e => e.revealWhen)) return null;
    const revealed = sec.entries.filter(
        e => getReferenceVisibility(e, state, ctx) === 'revealed',
    ).length;
    return `${revealed}/${sec.entries.length}`;
}
