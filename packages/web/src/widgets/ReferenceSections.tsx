import type {
    EvaluationContext,
    GameState,
    ReferenceEntry,
    ReferenceSection,
} from '@gameslate/sdk';
import { getReferenceEntryStatus, getReferenceVisibility } from '@gameslate/sdk';
import { useState } from 'react';
import type { GuideContext } from '../guide-context.js';
import { EntryDetails, Sequence } from './EntryDetails.js';
import { AskAction, EntryIcon, PinAction, StatusMark } from './GuideBits.js';
import { ReferenceSlotGrid } from './ReferenceSlots.js';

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
                <EntryIcon guide={guide} entry={entry} />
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
                    {/* one piece, so a long title wraps beside its picture, not under it */}
                    <span className="mm-song-title">
                        <EntryIcon guide={props.guide} entry={entry} size={22} />
                        <span className="mm-song-name">{entry.title}</span>
                    </span>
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

/** Unlocked / All: a switch between two views, drawn as Missions' Main / Side tabs. */
function ShowAllTabs(props: { showAll: boolean; onChange: (all: boolean) => void }) {
    const tab = (all: boolean, label: string) => (
        <button
            type="button"
            role="tab"
            aria-selected={props.showAll === all}
            className={`inv-subtab ${props.showAll === all ? 'active' : ''}`}
            onClick={() => props.onChange(all)}
        >
            {label}
        </button>
    );
    return (
        <div className="inv-subtabs" role="tablist" aria-label="Filter">
            {tab(false, 'Unlocked')}
            {tab(true, 'All')}
        </div>
    );
}

function SectionBody({
    section,
    state,
    ctx,
    guide,
    selected,
    onSelect,
}: {
    section: ReferenceSection;
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
    selected: string | null;
    onSelect: (entryId: string | null) => void;
}) {
    const [showAll, setShowAll] = useState(false);
    const views = section.entries.map(e => ({
        entry: e,
        visibility: state ? getReferenceVisibility(e, state, ctx) : 'unknown',
    }));
    const gated = section.entries.some(e => e.revealWhen);
    /* a slot grid keeps every slot in its place, the hidden ones blank */
    const shown =
        showAll || !gated || section.slots ? views : views.filter(v => v.visibility !== 'hidden');
    return (
        <div className="ref-acc-body">
            {gated && (
                /* the count is the section's badge: said once */
                <div className="quickref-filter-bar">
                    <ShowAllTabs showAll={showAll} onChange={setShowAll} />
                </div>
            )}
            {shown.length === 0 && (
                <p className="empty-note">Nothing unlocked yet. Tap “All” to preview.</p>
            )}
            {section.intro && <p className="guide-intro">{section.intro}</p>}
            {section.slots ? (
                <ReferenceSlotGrid
                    selected={selected}
                    onSelect={onSelect}
                    columns={section.slots.columns}
                    views={shown.map(v => ({
                        entry: v.entry,
                        hidden: v.visibility === 'hidden' && !showAll,
                    }))}
                    state={state}
                    ctx={ctx}
                    guide={guide}
                />
            ) : (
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
            )}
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
    /* one picked slot on the page: a tap in one section's grid moves the cursor from another */
    const [selected, setSelected] = useState<string | null>(null);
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
                                <SectionBody
                                    section={sec}
                                    state={state}
                                    ctx={ctx}
                                    guide={guide}
                                    selected={selected}
                                    onSelect={setSelected}
                                />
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
        const status = tracked.map(e => getReferenceEntryStatus(e, state, ctx));
        /* nothing read (a title screen, a file select): no count, rather than a false 0 */
        if (status.every(s => s === 'untracked')) return null;
        return `${status.filter(s => s === 'done').length}/${tracked.length}`;
    }
    if (!sec.entries.some(e => e.revealWhen)) return null;
    const revealed = sec.entries.filter(
        e => getReferenceVisibility(e, state, ctx) === 'revealed',
    ).length;
    return `${revealed}/${sec.entries.length}`;
}
