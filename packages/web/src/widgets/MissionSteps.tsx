import type { CatalogueMission, ConditionResult, GameState } from '@mabelguide/sdk';
import { getMissionProgress } from '@mabelguide/sdk';

/** A mission's own counter where the pack gives it one (7/15 fairies), else the steps done over the
 * steps listed; with any step the game can't answer, no count at all (MISSIONS-40). */
export function missionProgress(
    mission: CatalogueMission,
    steps: readonly ConditionResult[] | undefined,
    state: GameState,
): { current: number; target: number } | null {
    const own = getMissionProgress(mission, state);
    if (mission.progress || !steps?.length) return own;
    if (steps.includes('unknown')) return null;
    return { current: steps.filter(s => s === 'met').length, target: steps.length };
}

/* The step marked "Next" (MISSIONS-40): the first not done, once one is done, and never at or after
 * a step the game can't answer. -1 for none. */
function nextStep(steps: readonly ConditionResult[]): number {
    if (!steps.includes('met')) return -1;
    const next = steps.findIndex(s => s !== 'met');
    return steps[next] === 'unmet' ? next : -1;
}

/** A mission's steps, the done ones struck out and the next marked "Next" (MISSIONS-40); a failed
 * mission marks none, there being nothing left to do in it (MISSIONS-65). */
export function MissionSteps({
    steps,
    done,
    failed,
}: {
    steps: NonNullable<CatalogueMission['steps']>;
    done: readonly ConditionResult[];
    failed: boolean;
}) {
    const next = failed ? -1 : nextStep(done);
    return (
        <ol className="mission-steps">
            {steps.map((step, i) => (
                <li
                    key={step.id}
                    className={done[i] === 'met' ? 'is-done' : ''}
                    aria-current={i === next ? 'step' : undefined}
                >
                    {step.label}
                    {i === next && <span className="mission-step-next">Next</span>}
                </li>
            ))}
        </ol>
    );
}
