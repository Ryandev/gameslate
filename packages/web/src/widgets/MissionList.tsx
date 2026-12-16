import { FactLines } from './FactLines.js';
import { DoneMark, UnknownMark } from './GuideBits.js';
import type {
    CatalogueMission,
    EvaluationContext,
    GameState,
    MissionSection,
    MissionStatus,
    TimelineView,
} from '@gameslate/sdk';
import {
    evaluate,
    findMissionWhere,
    getMissionProgress,
    getMissionReach,
    getMissionStatus,
    isMissionAvailable,
} from '@gameslate/sdk';
import type { AskGuide } from './common.js';

export interface MissionListProps {
    missions: CatalogueMission[];
    group: 'main' | 'side';
    state: GameState;
    ctx: EvaluationContext;
    hideDone: boolean;
    /** quests not reached yet, locked ones included, leave the list, counted, not named
     * (MISSIONS-21) */
    hideNotReached?: boolean;
    onAsk: AskGuide;
    /** what a section's missions share, said once under its title (MISSIONS-20) */
    sections?: readonly MissionSection[];
}

function groupBySection(missions: CatalogueMission[]): Array<[string, CatalogueMission[]]> {
    const out = new Map<string, CatalogueMission[]>();
    for (const m of missions) {
        const key = m.section ?? '';
        out.set(key, [...(out.get(key) ?? []), m]);
    }
    return [...out.entries()];
}

function StatusTag({ status }: { status: MissionStatus }) {
    switch (status) {
        case 'done':
            return <DoneMark />;
        case 'failed':
            return <span className="goal-failed-tag">Failed</span>;
        case 'unknown':
            return <UnknownMark />;
        case 'active':
            /* the missing tick says it (MISSIONS-09) */
            return null;
    }
}

function MissionRow({
    mission,
    state,
    ctx,
    onAsk,
}: {
    mission: CatalogueMission;
    state: GameState;
    ctx: EvaluationContext;
    onAsk: AskGuide;
}) {
    const status = getMissionStatus(mission, state, ctx);
    const progress = getMissionProgress(mission, state);
    const pct = progress ? Math.round((progress.current / progress.target) * 100) : 0;
    return (
        <div className={`goal-item ${status === 'done' ? 'is-done' : ''}`}>
            <div className="goal-item-main">
                <span>{mission.title}</span>
                {progress && status !== 'done' && (
                    <span className="goal-prog-pill">
                        {progress.current}/{progress.target}
                    </span>
                )}
            </div>
            <div className="goal-item-right">
                <StatusTag status={status} />
                {status !== 'done' && mission.ask && (
                    <button
                        type="button"
                        className="bomber-ask-btn"
                        onClick={() => onAsk(mission.ask ?? mission.title)}
                    >
                        Ask Guide
                    </button>
                )}
            </div>
            <MissionFacts mission={mission} />
            {progress && status === 'active' && progress.current > 0 && (
                <div className="goal-prog-bar" aria-hidden="true">
                    <div className="goal-prog-fill" style={{ width: `${pct}%` }} />
                </div>
            )}
            {mission.steps && status !== 'done' && (
                <ol className="mission-steps">
                    {mission.steps.map(step => (
                        <li
                            key={step.id}
                            className={evaluate(step.done, state, ctx) === 'met' ? 'is-done' : ''}
                        >
                            {step.label}
                        </li>
                    ))}
                </ol>
            )}
        </div>
    );
}

/*
 * The whole row's width, not squeezed beside the status (MISSIONS-18): a mission's Where, Needs
 * and Reward lines, then its detail (MISSIONS-23), as a timeline entry draws them. `location`,
 * the older name of `where`, is its Where line: until sdk 0.5.18 it was drawn nowhere.
 */
function MissionFacts({ mission }: { mission: CatalogueMission }) {
    const where = findMissionWhere(mission);
    const { needsText, reward, detail } = mission;
    if (!where && !needsText && !reward)
        return detail ? <p className="sq-fairy-reward goal-item-detail">{detail}</p> : null;
    return (
        <div className="goal-item-detail goal-facts">
            <FactLines where={where} needsText={needsText} reward={reward} />
            {detail && <p className="sq-fairy-reward">{detail}</p>}
        </div>
    );
}

/**
 * What a section shows: its listed quests' statuses (its count, MISSIONS-19), the rows left
 * showing, and how many it hides as not reached (MISSIONS-21): a listed quest the save says is
 * ahead, and one locked by its open rule. Locked quests are counted only with the option on.
 */
function sectionView(list: CatalogueMission[], props: MissionListProps) {
    const { state, ctx, hideDone } = props;
    const listed = list.filter(m => isMissionAvailable(m, state, ctx));
    const statuses = listed.map(m => getMissionStatus(m, state, ctx));
    const hideNotReached = props.hideNotReached === true;
    const ahead = listed.map(m => hideNotReached && getMissionReach(m, state, ctx) === 'ahead');
    const shown = listed.filter((_, i) => !(hideDone && statuses[i] === 'done') && !ahead[i]);
    const locked = hideNotReached ? list.length - listed.length : 0;
    return { statuses, shown, hiddenCount: ahead.filter(Boolean).length + locked };
}

/** Any pack's main or side missions, grouped by section, with status from conditions. */
export function MissionList(props: MissionListProps) {
    const { missions, group, state, ctx, onAsk } = props;
    const notes = new Map((props.sections ?? []).map(s => [s.section, s.note]));
    return (
        <>
            {groupBySection(missions.filter(m => m.group === group)).map(([section, list]) => {
                const { statuses, shown, hiddenCount } = sectionView(list, props);
                if (shown.length === 0 && hiddenCount === 0) return null;
                return (
                    <div key={section || group} className="goal-section">
                        {section && (
                            <div className="sec-kicker">
                                <span>{section}</span>
                                {statuses.length > 0 && <SectionCount statuses={statuses} />}
                            </div>
                        )}
                        {section && notes.has(section) && (
                            <p className="guide-intro goal-section-note">{notes.get(section)}</p>
                        )}
                        {shown.length > 0 && (
                            <div className="goal-list">
                                {shown.map(m => (
                                    <MissionRow
                                        key={m.id}
                                        mission={m}
                                        state={state}
                                        ctx={ctx}
                                        onAsk={onAsk}
                                    />
                                ))}
                            </div>
                        )}
                        {hiddenCount > 0 && (
                            <p className="empty-note goal-ahead-note">
                                {hiddenCount} more not reached yet
                            </p>
                        )}
                    </div>
                );
            })}
        </>
    );
}

const TIMELINE_PILL: Record<TimelineView['entries'][number]['status'], string> = {
    done: 'is-done-pill',
    now: 'is-live-pill',
    soon: 'is-soon-pill',
    later: 'is-muted-pill',
    missed: 'is-muted-pill',
};

type TimelineEntry = TimelineView['entries'][number];

/*
 * MISSIONS-22: an entry with facts gives them, then its detail, across the row's whole width under
 * the title and status (MISSIONS-18): beside them the lines wrapped a word at a time on a phone.
 * An entry without facts (an older plugin's) keeps its detail under its time, as before.
 */
function TimelineEntryRow({ e, onAsk }: { e: TimelineEntry; onAsk: AskGuide }) {
    const hasFacts = Boolean(e.where ?? e.needsText ?? e.reward);
    const detail = e.detail && <span className="sq-fairy-reward">{e.detail}</span>;
    return (
        <div className={`goal-item ${e.status === 'done' ? 'is-done' : ''}`}>
            <div className="goal-item-main">
                <span>{e.title}</span>
                <span className="sq-fairy-reward">{e.when}</span>
                {!hasFacts && detail}
            </div>
            <div className="goal-item-right">
                <span className={`bomber-badge ${TIMELINE_PILL[e.status]}`}>{e.status}</span>
                {e.ask && e.status !== 'done' && (
                    <button
                        type="button"
                        className="bomber-ask-btn"
                        onClick={() => onAsk(e.ask ?? e.title)}
                    >
                        Ask Guide
                    </button>
                )}
            </div>
            {hasFacts && (
                <div className="goal-item-detail goal-facts">
                    <FactLines where={e.where} needsText={e.needsText} reward={e.reward} />
                    {detail}
                </div>
            )}
        </div>
    );
}

/** A pack-computed schedule (e.g. Bombers' Notebook), rendered generically. */
export function TimelineList({ timeline, onAsk }: { timeline: TimelineView; onAsk: AskGuide }) {
    return (
        <div className="goal-section">
            <div className="sec-kicker">
                <span>{timeline.title}</span>
                {timeline.subtitle && <span>{timeline.subtitle}</span>}
            </div>
            <div className="goal-list timeline-list">
                {timeline.entries.map(e => (
                    <TimelineEntryRow key={e.id} e={e} onAsk={onAsk} />
                ))}
            </div>
        </div>
    );
}

/**
 * A section's "done/total", over the missions whose state is read (MISSIONS-17): an unread one is
 * neither done nor not done, so it is counted aside rather than as "0 of". `count` is null when
 * none is read.
 */
export function sectionCount(statuses: MissionStatus[]): {
    count: string | null;
    untracked: number;
} {
    const untracked = statuses.filter(s => s === 'unknown').length;
    if (untracked === statuses.length) return { count: null, untracked };
    const done = statuses.filter(s => s === 'done').length;
    return { count: `${done}/${statuses.length - untracked}`, untracked };
}

/** The count, with what isn't read said quietly (MISSIONS-06). */
function SectionCount({ statuses }: { statuses: MissionStatus[] }) {
    const { count, untracked } = sectionCount(statuses);
    if (count === null) return <UnknownMark size={16} className="is-untracked" />;
    return <UntrackedCount count={count} untracked={untracked} />;
}

/**
 * A count with "N" and the unknown mark on its own line under it, a section's and a chapter's
 * alike: beside it, "4/4 · 2 not tracked" read as finished (MISSIONS-14, MISSIONS-17).
 */
export function UntrackedCount(props: { count: string; untracked: number; className?: string }) {
    const { count, untracked, className } = props;
    if (untracked === 0) return <span className={className}>{count}</span>;
    return (
        <span className={className ? `${className} has-untracked` : 'has-untracked'}>
            <span className="count-figure">{count}</span>
            <span className="is-untracked">
                {/* the line break is only seen: without a pause it is heard as "4/62" */}
                <span className="visually-hidden">, </span>
                {`${untracked} `}
                <UnknownMark size={14} />
            </span>
        </span>
    );
}
