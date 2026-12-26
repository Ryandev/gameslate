import type {
    EvaluationContext,
    GameState,
    ReferenceEntry,
    ReferenceSection,
    SpoilerLevel,
} from '@gameslate/sdk';
import {
    evaluate,
    getReferenceEntryStatus,
    getReferenceVisibility,
    referenceFound,
    spoilerKey,
    type SpoilerView,
} from '@gameslate/sdk';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { UnseenRow, useSpoilers } from './Spoilers.js';
import { useState } from 'react';
import type { GuideContext } from '../prompt/guide-context.js';
import { entryIconSrc } from '../prompt/guide-context.js';
import { ActorPicture } from './ActorFactsCard.js';
import { EntryDetails, Sequence } from './EntryDetails.js';
import { AskAction, EntryIcon, PinAction, StatusMark } from './GuideBits.js';
import { ActorFilterChips } from './ActorFilterChips.js';
import {
    NO_FILTERS,
    useReferenceFilters,
    type FilterMemory,
    type KeptFilters,
} from './useReferenceFilters.js';
import { ReferenceSlotGrid } from './ReferenceSlots.js';
import { PadPanel } from '../pad/PadPanel.js';
import { padNeedName, padRowView } from '../pad/padSpoilers.js';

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

/** A row with a summary: the summary and its motion (QUEST-96) always, the rest only once the player taps it open. */
function GuideEntryCard({ entry, hidden, state, ctx, guide }: EntryProps) {
    const [open, setOpen] = useState(false);
    const status = state ? getReferenceEntryStatus(entry, state, ctx) : 'untracked';
    const tracked = Boolean(entry.item ?? entry.done);
    const picture = entryIconSrc(guide, entry);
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
                    {entry.sequence && <Sequence steps={entry.sequence} />}
                </span>
                {tracked && <StatusMark status={status} kind={entry.item ? 'item' : 'secret'} />}
            </button>
            {open && (
                <div className="guide-entry-body">
                    {picture && <ActorPicture src={picture} />}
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

/* SPOILERS-11: an entry is seen once found or unlocked (its reveal), or when nobody finds it and
 * it names nothing unseen. With nothing read, a reveal can't hold. */
function entryView(
    scope: SpoilerScope,
    section: ReferenceSection,
    entry: ReferenceEntry,
    { state, ctx }: { state: GameState | null; ctx: EvaluationContext },
): SpoilerView {
    const safe = entry.revealWhen
        ? state
            ? evaluate(entry.revealWhen, state, ctx)
            : 'unknown'
        : undefined;
    return scope.view(
        spoilerKey.reference(section.id, entry.id),
        { found: state ? referenceFound(entry, state, ctx) : 'unknown', safe, kind: 'title' },
        [entry.title],
    );
}

export interface EntryView {
    entry: ReferenceEntry;
    locked: boolean;
    view: SpoilerView;
}

export function sectionViews(
    scope: SpoilerScope,
    section: ReferenceSection,
    state: GameState | null,
    ctx: EvaluationContext,
): EntryView[] {
    return section.entries.map(e => ({
        entry: e,
        /* at level 3, an entry still locked is drawn greyed, "Not yet" */
        locked: state !== null && getReferenceVisibility(e, state, ctx) === 'hidden',
        view: entryView(scope, section, e, { state, ctx }),
    }));
}

/* a slot grid keeps every slot in its place, one left out blank (QUEST-06) */
export const listedViews = (section: ReferenceSection, views: EntryView[]) =>
    section.slots ? views : views.filter(v => v.view !== 'withheld');

/* with no state read, nothing is known to be locked: say nothing (fail-loud) */
function SectionBody({
    section,
    views,
    state,
    ctx,
    guide,
    selected,
    onSelect,
    memory,
}: {
    memory: FilterMemory;
    section: ReferenceSection;
    views: EntryView[];
    state: GameState | null;
    ctx: EvaluationContext;
    guide: GuideContext;
    selected: string | null;
    onSelect: (entryId: string | null) => void;
}) {
    const { scope } = useSpoilers();
    const listed = listedViews(section, views);
    const f = useReferenceFilters(section.filters, listed, state, memory);
    const rows = f.rows;
    return (
        <div className="ref-acc-body">
            {listed.length === 0 && state !== null && (
                <p className="empty-note">Nothing unlocked yet.</p>
            )}
            {section.intro && <p className="guide-intro">{section.intro}</p>}
            {/* PADREF-18: no pad named, nothing here */}
            <PadPanel
                pad={section.pad}
                entries={section.entries}
                view={e => views.find(v => v.entry.id === e.id)?.view ?? 'withheld'}
                rowView={padRowView(state, ctx)}
                needName={padNeedName(scope, guide.itemLabel, state, ctx)}
            />
            {f.filters.length > 0 && (
                <ActorFilterChips filters={f.filters} held={f.held} state={state} onPick={f.pick} />
            )}
            {f.activeWords.length > 0 && rows.length === 0 && (
                <p className="empty-note actor-none">Nothing matches {f.activeWords.join(', ')}.</p>
            )}
            {section.slots ? (
                <ReferenceSlotGrid
                    selected={selected}
                    onSelect={onSelect}
                    columns={section.slots.columns}
                    sectionId={section.id}
                    views={listed}
                    state={state}
                    ctx={ctx}
                    guide={guide}
                />
            ) : (
                <div className="mm-song-list ref-rows">
                    {rows.map(v =>
                        v.view === 'masked' ? (
                            <UnseenRow
                                key={v.entry.id}
                                className="mm-song-card"
                                revealKey={spoilerKey.reference(section.id, v.entry.id)}
                            />
                        ) : (
                            <EntryCard
                                key={v.entry.id}
                                entry={v.entry}
                                hidden={v.locked}
                                state={state}
                                ctx={ctx}
                                guide={guide}
                            />
                        ),
                    )}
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
    /* the chips of each section, kept while the page is open as the enemy list's are */
    const [kept, setKept] = useState<Record<string, KeptFilters>>({});
    const { scope } = useSpoilers();
    return (
        <>
            {sections.map(sec => {
                const views = sectionViews(scope, sec, state, ctx);
                /* SPOILERS-31: a section whose entries are all left out draws nothing, so its
                 * heading, intro and count hint at nothing */
                if (sec.entries.length > 0 && listedViews(sec, views).length === 0) return null;
                const open = isOpen(sec);
                const badge =
                    sec.badge ?? countBadge(sec, views, { state, ctx, level: scope.level });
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
                                    views={views}
                                    state={state}
                                    ctx={ctx}
                                    guide={guide}
                                    selected={selected}
                                    onSelect={setSelected}
                                    memory={{
                                        kept: kept[sec.id] ?? NO_FILTERS,
                                        keep: next => setKept(k => ({ ...k, [sec.id]: next })),
                                    }}
                                />
                            </div>
                        )}
                    </section>
                );
            })}
        </>
    );
}

/* SPOILERS-31: the count follows the level. A "done" count is over the entries drawn at level 1
 * (the whole set at 2 and 3, where the "?" rows are in their places); the "revealed of all" count
 * gives the total away, so only level 3 draws it. */
function countBadge(
    sec: ReferenceSection,
    views: EntryView[],
    { state, ctx, level }: { state: GameState | null; ctx: EvaluationContext; level: SpoilerLevel },
): string | null {
    if (!state) return null;
    /* rows the save ticks off count what's done; else rows a condition reveals count what's open */
    const tracked = (
        level === 'found' ? listedViews(sec, views).map(v => v.entry) : sec.entries
    ).filter(e => e.item ?? e.done);
    if (tracked.length > 0) {
        const status = tracked.map(e => getReferenceEntryStatus(e, state, ctx));
        /* nothing read (a title screen, a file select): no count, rather than a false 0 */
        if (status.every(s => s === 'untracked')) return null;
        return `${status.filter(s => s === 'done').length}/${tracked.length}`;
    }
    if (level !== 'all' || !sec.entries.some(e => e.revealWhen)) return null;
    const revealed = sec.entries.filter(
        e => getReferenceVisibility(e, state, ctx) === 'revealed',
    ).length;
    return `${revealed}/${sec.entries.length}`;
}
