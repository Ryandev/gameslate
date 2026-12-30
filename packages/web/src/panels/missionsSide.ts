import type {
    CatalogueMission,
    EvaluationContext,
    GameState,
    PackData,
    TimelineView,
} from '@mabelguide/sdk';
import { hiddenByWhen, isSideTimeline } from '../widgets/MissionList.js';

/** Whether the Side Quests tab has anything: the pack's timelines or side missions, or notes. */
export function hasSideContent(p: {
    pack: PackData | undefined;
    timelines: readonly TimelineView[];
    showPersonalNotes: boolean;
    customPinCount: number;
    /** the save, to leave out a side mission its `when` hides (MISSIONS-41) */
    state?: GameState | null;
    ctx?: EvaluationContext | null;
}): boolean {
    const { state, ctx } = p;
    const hidden = (m: CatalogueMission) => !!state && !!ctx && hiddenByWhen(m, state, ctx);
    if (p.pack?.catalogue.missions.some(m => m.group === 'side' && !hidden(m))) return true;
    if (p.timelines.some(isSideTimeline)) return true;
    return p.showPersonalNotes && p.customPinCount > 0;
}
