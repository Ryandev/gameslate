import { DetailHow } from './DetailHow.js';
import { FactLines } from './FactLines.js';
import type { GuideContext } from '../prompt/guide-context.js';
import { entryArt, missionArt, RowPicture } from './RowPicture.js';
import { hasArt, type StepArt } from './step-art.js';
import { RowPinAction } from './RowPinAction.js';
import { AskGuideButton } from './AskGuideButton.js';
import { MissionSteps, missionProgress } from './MissionSteps.js';
import { DoneMark, UnknownMark } from './GuideBits.js';
import type {
    CatalogueMission,
    EvaluationContext,
    GameState,
    MissionSection,
    MissionStatus,
    TimelineView,
} from '@mabelguide/sdk';
import {
    evaluate,
    findMissionWhere,
    getMissionStatus,
    isMissionAvailable,
    isMissionSectionWithheld,
    missionFacts,
    spoilerKey,
    type ConditionResult,
    type SpoilerView,
} from '@mabelguide/sdk';
import type { AskGuide } from './common.js';
import type { MissionsOptions } from '../settings/appConfig.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import { keptBack, KeptBackNote, UnseenRow, useSpoilers } from './Spoilers.js';

export interface MissionListProps {
    missions: CatalogueMission[];
    group: 'main' | 'side';
    state: GameState;
    ctx: EvaluationContext;
    hideDone: boolean;
    onAsk: AskGuide;
    guide: GuideContext;
    /** what a section's missions share, said once under its title (MISSIONS-20) */
    sections?: readonly MissionSection[];
    /** said in one line when the group has missions and none is drawn (MISSIONS-66) */
    noneDrawnNote?: string;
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
    guide,
    art,
    aligned,
}: {
    mission: CatalogueMission;
    state: GameState;
    ctx: EvaluationContext;
    onAsk: AskGuide;
    guide: GuideContext;
    art: StepArt | null;
    /** another row of its list has a picture (MISSIONS-60) */
    aligned: boolean;
}) {
    const status = getMissionStatus(mission, state, ctx);
    /* MISSIONS-40: listed steps are counted where the mission has no counter of its own */
    const stepStates = mission.steps?.map(step => evaluate(step.done, state, ctx));
    const progress = missionProgress(mission, stepStates, state);
    /* the count is the game's own (a hacked 53/10); only the bar stops at full */
    const pct = progress
        ? Math.min(100, Math.round((progress.current / progress.target) * 100))
        : 0;
    return (
        <div className={`goal-item ${status === 'done' ? 'is-done' : ''}`}>
            <RowPicture art={art} aligned={aligned} variant="mini" />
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
                    <AskGuideButton onAsk={() => onAsk(mission.ask ?? mission.title)} />
                )}
            </div>
            <MissionFacts mission={mission} done={status === 'done'} />
            {progress && status === 'active' && progress.current > 0 && (
                <div className="goal-prog-bar" aria-hidden="true">
                    <div className="goal-prog-fill" style={{ width: `${pct}%` }} />
                </div>
            )}
            {mission.steps && stepStates && status !== 'done' && (
                <MissionSteps
                    steps={mission.steps}
                    done={stepStates}
                    failed={status === 'failed'}
                />
            )}
            {status === 'active' && (
                <RowPinAction guide={guide} pins={mission.pins} state={state} ctx={ctx} />
            )}
        </div>
    );
}

/*
 * The whole row's width, not squeezed beside the status (MISSIONS-18): a mission's Where, Needs
 * and Reward lines, then its detail (MISSIONS-23), as a timeline entry draws them. `location`,
 * the older name of `where`, is its Where line: until sdk 0.5.18 it was drawn nowhere.
 */
function MissionFacts({ mission, done }: { mission: CatalogueMission; done: boolean }) {
    const where = findMissionWhere(mission);
    const { needsText, reward, detail } = mission;
    /* SPOILERS-83: a main mission's detail is plain facts (a cup's tracks, a medal's hits), drawn at
     * once; SPOILERS-81: a side quest's tells how, so it waits behind Show how */
    const early = mission.group === 'main';
    if (!where && !needsText && !reward) {
        if (!detail) return null;
        const line = <p className="sq-fairy-reward goal-item-detail">{detail}</p>;
        return early ? (
            line
        ) : (
            <DetailHow id={mission.id} done={done} wide>
                {line}
            </DetailHow>
        );
    }
    return (
        <div className="goal-item-detail goal-facts">
            <FactLines where={where} needsText={needsText} reward={reward} />
            {detail &&
                (early ? (
                    <p className="sq-fairy-reward">{detail}</p>
                ) : (
                    <DetailHow id={mission.id} done={done}>
                        <p className="sq-fairy-reward">{detail}</p>
                    </DetailHow>
                ))}
        </div>
    );
}

/* SPOILERS-10: a quest is seen once reached (MISSIONS-21's signs), or its pack's reveal holds */
function missionView(
    m: CatalogueMission,
    props: MissionListProps,
    scope: SpoilerScope,
): { view: SpoilerView; found: ConditionResult } {
    const { state, ctx } = props;
    const facts = missionFacts(m, state, ctx);
    const view = scope.view(spoilerKey.mission(m.id), facts, [m.title]);
    return { view, found: facts.found };
}

/** Whether a mission's `when` reads unmet: it is not on the page at all, so nothing hints at it
 * (MISSIONS-41). One an availableWhen locks is not this: it is hinted at, as kept back. */
export function hiddenByWhen(
    m: CatalogueMission,
    state: Parameters<typeof evaluate>[1],
    ctx: Parameters<typeof evaluate>[2],
): boolean {
    return m.when !== undefined && evaluate(m.when, state, ctx) === 'unmet';
}

/**
 * What a section shows: its listed quests' statuses (its count, MISSIONS-19), the rows left
 * showing, a "?" for each the level masks, and how many it keeps back (MISSIONS-21, SPOILERS-10):
 * a listed quest left out at level 1, and one locked by its open rule. Locked quests are counted
 * only at level 1.
 */
function sectionView(all: CatalogueMission[], props: MissionListProps, scope: SpoilerScope) {
    const { state, ctx, hideDone } = props;
    /* MISSIONS-41: a mission its `when` hides is no part of the section, nor of what it keeps back */
    const list = all.filter(m => !hiddenByWhen(m, state, ctx));
    const listed = list
        .filter(m => isMissionAvailable(m, state, ctx))
        .map(mission => ({
            mission,
            status: getMissionStatus(mission, state, ctx),
            ...missionView(mission, props, scope),
        }));
    const locked = scope.level === 'found' ? list.length - listed.length : 0;
    const kept = keptBack(listed);
    return {
        statuses: listed.map(r => r.status),
        rows: listed.filter(r => r.view !== 'withheld' && !(hideDone && r.status === 'done')),
        kept: { notFound: kept.notFound + locked, unread: kept.unread },
    };
}

const listClass = (aligned: boolean) => (aligned ? 'goal-list has-pics' : 'goal-list');

function MissionRows(
    props: Pick<MissionListProps, 'state' | 'ctx' | 'onAsk' | 'guide'> & {
        rows: ReturnType<typeof sectionView>['rows'];
        scope: SpoilerScope;
    },
) {
    const { state, ctx, onAsk, guide, scope } = props;
    /* a masked row's picture is not even asked for (MISSIONS-61) */
    const rows = props.rows.map(r => ({
        ...r,
        art:
            r.view === 'shown'
                ? missionArt(r.mission, r.status, { guide, state, ctx, scope })
                : null,
    }));
    const aligned = rows.some(r => hasArt(r.art));
    return (
        <div className={listClass(aligned)}>
            {rows.map(({ mission: m, view, art }) =>
                view === 'masked' ? (
                    <UnseenRow
                        key={m.id}
                        className="goal-item"
                        revealKey={spoilerKey.mission(m.id)}
                    />
                ) : (
                    <MissionRow
                        key={m.id}
                        mission={m}
                        {...{ state, ctx, onAsk, guide, art, aligned }}
                    />
                ),
            )}
        </div>
    );
}

/** Any pack's main or side missions, grouped by section, with status from conditions. */
export function MissionList(props: MissionListProps) {
    const { missions, group, state, ctx, onAsk } = props;
    const notes = new Map((props.sections ?? []).map(s => [s.section, s.note]));
    const { scope } = useSpoilers();
    /* SPOILERS-29: a section whose reveal doesn't hold isn't hinted at, not even by a count */
    const withheld = (section: string) =>
        isMissionSectionWithheld(
            scope.level,
            { section: section || undefined, sections: props.sections },
            state,
            ctx,
        );
    const inGroup = missions.filter(m => m.group === group);
    const drawn = groupBySection(inGroup).map(([section, list]) => {
        if (withheld(section)) return null;
        const { statuses, rows, kept } = sectionView(list, props, scope);
        if (rows.length === 0 && kept.notFound === 0 && kept.unread === 0) return null;
        return (
            <div key={section || group} className="goal-section">
                {section && (
                    <div className="sec-kicker">
                        <span>{section}</span>
                        {statuses.length > 0 && <SectionCount statuses={statuses} />}
                    </div>
                )}
                {section && notes.get(section) !== undefined && (
                    <p className="guide-intro goal-section-note">{notes.get(section)}</p>
                )}
                {rows.length > 0 && (
                    <MissionRows
                        rows={rows}
                        {...{ state, ctx, onAsk, scope }}
                        guide={props.guide}
                    />
                )}
                <KeptBackNote
                    {...kept}
                    text={n => `${n} more not reached yet`}
                    className="empty-note goal-ahead-note"
                />
            </div>
        );
    });
    /* MISSIONS-66: no name, no count; only the plain line, and only for missions the game has */
    const noneDrawn =
        props.noneDrawnNote !== undefined &&
        drawn.every(d => d === null) &&
        inGroup.some(m => !hiddenByWhen(m, state, ctx));
    return (
        <>
            {drawn}
            {noneDrawn && <p className="empty-note goal-none-note">{props.noneDrawnNote}</p>}
        </>
    );
}

type TimelineStatus = NonNullable<TimelineView['entries'][number]['status']>;

const TIMELINE_PILL: Record<TimelineStatus, string> = {
    done: 'is-done-pill',
    /* can be replayed any time, so the open style, not missed's muted one (MISSIONS-31) */
    partial: 'is-soon-pill',
    now: 'is-live-pill',
    soon: 'is-soon-pill',
    later: 'is-muted-pill',
    missed: 'is-muted-pill',
};

type TimelineEntry = TimelineView['entries'][number];

/* the words the pill shows where the status isn't one itself */
const TIMELINE_PILL_TEXT: Partial<Record<TimelineStatus, string>> = {
    partial: 'More to get',
};

/* MISSIONS-56: nothing is left to go to once an entry is done, nor until next time once missed */
const openPins = (e: TimelineEntry) =>
    e.status === 'done' || e.status === 'missed' ? undefined : e.pins;

/* MISSIONS-77: no status, no pill; with no question either there is nothing to draw, so no empty box */
function TimelineEntryRight({ e, onAsk }: { e: TimelineEntry; onAsk: AskGuide }) {
    const ask = e.status === 'done' ? undefined : e.ask;
    if (!e.status && !ask) return null;
    return (
        <div className="goal-item-right">
            {e.status && (
                <span className={`bomber-badge ${TIMELINE_PILL[e.status]}`}>
                    {TIMELINE_PILL_TEXT[e.status] ?? e.status}
                </span>
            )}
            {ask && <AskGuideButton onAsk={() => onAsk(ask)} />}
        </div>
    );
}

/* MISSIONS-22: facts, then detail, across the row's width (MISSIONS-18); an entry without facts
 * keeps its detail under its time. MISSIONS-51: only an entry with a time has a picture. */
function TimelineEntryRow(
    props: { e: TimelineEntry; art: StepArt | null; aligned: boolean } & Omit<
        TimelineProps,
        'timeline'
    >,
) {
    const { e, onAsk } = props;
    const hasFacts = Boolean(e.where ?? e.needsText ?? e.reward);
    /* SPOILERS-81: the detail tells how, so it waits behind Show how */
    const detail = e.detail && (
        <DetailHow id={e.id} done={e.status === 'done'}>
            <span className="sq-fairy-reward">{e.detail}</span>
        </DetailHow>
    );
    return (
        <div className={`goal-item ${e.status === 'done' ? 'is-done' : ''}`}>
            <RowPicture art={props.art} aligned={props.aligned} variant="time" />
            <div className="goal-item-main">
                <span>{e.title}</span>
                <span className="sq-fairy-reward">{e.when}</span>
                {!hasFacts && detail}
            </div>
            <TimelineEntryRight e={e} onAsk={onAsk} />
            {hasFacts && (
                <div className="goal-item-detail goal-facts">
                    <FactLines where={e.where} needsText={e.needsText} reward={e.reward} />
                    {detail}
                </div>
            )}
            <RowPinAction
                guide={props.guide}
                pins={openPins(e)}
                state={props.state}
                ctx={props.ctx}
            />
        </div>
    );
}

interface TimelineProps {
    timeline: TimelineView;
    onAsk: AskGuide;
    guide?: GuideContext | undefined;
    /** what an entry's `pins` are read by; without them it has no Show on map */
    state?: GameState | null | undefined;
    ctx?: EvaluationContext | null | undefined;
    hideDone?: boolean;
}

/**
 * A pack-computed schedule (e.g. Bombers' Notebook), rendered generically. `hideDone` leaves out
 * its done entries, and the whole list once none is left (MISSIONS-34); an entry with more to get
 * is not done.
 */
export function TimelineList({
    timeline,
    onAsk,
    guide,
    state,
    ctx,
    hideDone = false,
}: TimelineProps) {
    const entries = hideDone ? timeline.entries.filter(e => e.status !== 'done') : timeline.entries;
    const { scope } = useSpoilers();
    if (hideDone && entries.length === 0) return null;
    const rows = entries.map(e => ({ e, art: entryArt(e, { guide, state, ctx, scope }) }));
    const aligned = rows.some(r => hasArt(r.art));
    return (
        <div className="goal-section">
            <div className="sec-kicker timeline-kicker">
                <span>{timeline.title}</span>
                {timeline.subtitle && <span>{timeline.subtitle}</span>}
            </div>
            <div className={`${listClass(aligned)} timeline-list`}>
                {rows.map(({ e, art }) => (
                    <TimelineEntryRow
                        key={e.id}
                        {...{ e, art, aligned, onAsk, guide, state, ctx }}
                    />
                ))}
            </div>
        </div>
    );
}

/* a timeline names its tab; without one it is a side quest's (MISSIONS-33) */
export const isSideTimeline = (t: TimelineView) => (t.group ?? 'side') === 'side';

/** The timelines of one tab, done entries hidden by its option (MISSIONS-33, MISSIONS-34). */
export function TabTimelines(props: {
    timelines: readonly TimelineView[];
    tab: 'main' | 'side';
    options: MissionsOptions;
    onAsk: AskGuide;
    guide?: GuideContext;
    gameState?: GameState | null;
    ctx?: EvaluationContext | null;
}) {
    const { tab, options } = props;
    const hideDone =
        tab === 'side' ? options.hideCompletedSideQuests : options.hideFinishedChapters;
    return props.timelines
        .filter(t => isSideTimeline(t) === (tab === 'side'))
        .map(t => (
            <TimelineList
                key={t.id}
                timeline={t}
                onAsk={props.onAsk}
                guide={props.guide}
                state={props.gameState}
                ctx={props.ctx}
                hideDone={hideDone}
            />
        ));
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
