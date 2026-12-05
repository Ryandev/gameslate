import type { GamePack, GameState, StatusStripView, TimelineView } from '@gameslate/sdk';
import { readCounter } from '@gameslate/sdk';
import { catalogue } from './catalogue.js';
import type { EvaluatedMmScheduleEntry, MmCyclePhase } from './schedule.js';
import { evaluateMmBomberSchedule } from './schedule.js';

/*
 * 2 Ship 2 Harkinian (Majora's Mask). The 3-day cycle is pack-computed: a status strip
 * (clock + Moonfall countdown) and the Bombers' Notebook timeline, both rendered by
 * generic widgets.
 */
const PHASE_LABEL: Record<MmCyclePhase, string> = {
    day_1: 'Day 1',
    night_1: 'Night 1',
    day_2: 'Day 2',
    night_2: 'Night 2',
    day_3: 'Final Day',
    night_3: 'Final Night',
};

function statusStrip(state: GameState): StatusStripView | null {
    /* On the title and file-select screens there is no cycle yet: a clock there would be noise. */
    if (state.phase === 'title' || state.phase === 'menu') return null;
    if (readCounter(state, 'clockMinutes') === undefined && !state.difficulty) return null;
    const s = evaluateMmBomberSchedule(state);
    return {
        label: PHASE_LABEL[s.currentPhase],
        ...(s.clockText ? { detail: s.clockText } : {}),
        right: `${s.hoursUntilMoonfall.toFixed(1)}h to Moonfall`,
        progressPct: s.cycleProgressPct,
        tone: s.currentDayNum === 3 ? 'warning' : 'normal',
        icon: s.isNightNow ? 'night' : 'day',
    };
}

const TIMING: Record<
    EvaluatedMmScheduleEntry['timingStatus'],
    TimelineView['entries'][number]['status']
> = {
    active_now: 'now',
    upcoming: 'soon',
    active_phase: 'soon',
    tonight: 'soon',
    passed: 'missed',
    other_day: 'later',
};

function timelines(state: GameState): TimelineView[] {
    const s = evaluateMmBomberSchedule(state);
    return [
        {
            id: 'bombers_notebook',
            title: "Bombers' Notebook",
            subtitle: `${s.clockText ? `${s.clockText} · ` : ''}${s.regularMasksOwned}/20 masks`,
            entries: s.entries.map(e => ({
                id: e.id,
                title: e.title,
                when: `${e.timeLabel} · ${e.locationLabel}`,
                detail: `${e.rewardLabel}. ${e.summary}`,
                status: e.obtained ? 'done' : TIMING[e.timingStatus],
                ask: `How do I complete "${e.title}" (${e.timeLabel}, ${e.locationLabel}) for the ${e.rewardLabel}?`,
            })),
        },
    ];
}

function describeState(state: GameState): string[] {
    const facts: string[] = [];
    const s = evaluateMmBomberSchedule(state);
    facts.push(
        `it is ${PHASE_LABEL[s.currentPhase]}${s.clockText ? ` at ${s.clockText}` : ''}, ${s.hoursUntilMoonfall.toFixed(1)} hours until the moon falls`,
    );
    facts.push(
        `${s.regularMasksOwned}/20 masks, ${s.transformationMasksOwned}/4 transformation masks, ${s.bossRemainsOwned}/4 Giants freed`,
    );
    const hearts = readCounter(state, 'heartContainers');
    if (hearts !== undefined) facts.push(`${hearts} heart containers`);
    return facts;
}

const pack: GamePack = {
    id: '2ship2harkinian',
    title: "The Legend of Zelda: Majora's Mask (2 Ship 2 Harkinian)",
    catalogue,
    /* the N64 engines use roughly 20 world units per metre */
    world: { unitsPerMeter: 20 },
    describeState,
    ui: { statusStrip, timelines },
};

export default pack;
