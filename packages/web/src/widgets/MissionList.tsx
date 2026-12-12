import { DoneMark } from './GuideBits.js';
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
    /** quests not reached yet leave the list, counted, not named (MISSIONS-21) */
    hideAhead?: boolean;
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
            return <span className="goal-open-tag">Not tracked</span>;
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
            {/* the whole row's width, not squeezed beside the status (MISSIONS-18) */}
            {mission.detail && <p className="sq-fairy-reward goal-item-detail">{mission.detail}</p>}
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

/** Any pack's main or side missions, grouped by section, with status from conditions. */
export function MissionList(props: MissionListProps) {
    const { missions, group, state, ctx, hideDone, onAsk } = props;
    const notes = new Map((props.sections ?? []).map(s => [s.section, s.note]));
    const available = missions.filter(m => m.group === group && isMissionAvailable(m, state, ctx));
    return (
        <>
            {groupBySection(available).map(([section, list]) => {
                /* the count is the section's, the hidden finished ones included (MISSIONS-19) */
                const statuses = list.map(m => getMissionStatus(m, state, ctx));
                const ahead = list.map(
                    m => props.hideAhead === true && getMissionReach(m, state, ctx) === 'ahead',
                );
                const shown = list.filter(
                    (_, i) => !(hideDone && statuses[i] === 'done') && !ahead[i],
                );
                const aheadCount = ahead.filter(Boolean).length;
                if (shown.length === 0 && aheadCount === 0) return null;
                return (
                    <div key={section || group} className="goal-section">
                        {section && (
                            <div className="sec-kicker">
                                <span>{section}</span>
                                <SectionCount statuses={statuses} />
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
                        {aheadCount > 0 && (
                            <p className="empty-note goal-ahead-note">
                                {aheadCount} more not reached yet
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

/** A pack-computed schedule (e.g. Bombers' Notebook), rendered generically. */
export function TimelineList({ timeline, onAsk }: { timeline: TimelineView; onAsk: AskGuide }) {
    return (
        <div className="goal-section">
            <div className="sec-kicker">
                <span>{timeline.title}</span>
                {timeline.subtitle && <span>{timeline.subtitle}</span>}
            </div>
            <div className="goal-list">
                {timeline.entries.map(e => (
                    <div key={e.id} className={`goal-item ${e.status === 'done' ? 'is-done' : ''}`}>
                        <div className="goal-item-main">
                            <span>{e.title}</span>
                            <span className="sq-fairy-reward">{e.when}</span>
                            {e.detail && <span className="sq-fairy-reward">{e.detail}</span>}
                        </div>
                        <div className="goal-item-right">
                            <span className={`bomber-badge ${TIMELINE_PILL[e.status]}`}>
                                {e.status}
                            </span>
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
                    </div>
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
    if (count === null) return <span className="is-untracked">Not tracked</span>;
    return <UntrackedCount count={count} untracked={untracked} />;
}

/**
 * A count with "N not tracked" on its own line under it, a section's and a chapter's alike: beside
 * it, "4/4 · 2 not tracked" read as finished (MISSIONS-14, MISSIONS-17).
 */
export function UntrackedCount(props: { count: string; untracked: number; className?: string }) {
    const { count, untracked, className } = props;
    if (untracked === 0) return <span className={className}>{count}</span>;
    return (
        <span className={className ? `${className} has-untracked` : 'has-untracked'}>
            <span className="count-figure">{count}</span>
            <span className="is-untracked">{untracked} not tracked</span>
        </span>
    );
}
