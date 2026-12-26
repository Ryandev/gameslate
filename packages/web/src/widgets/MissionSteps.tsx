import type { CatalogueMission, GameState } from '@gameslate/sdk';
import { getMissionProgress } from '@gameslate/sdk';

/** The steps done over the steps listed when a mission lists any, else its own counter (MISSIONS-40). */
export function missionProgress(
    mission: CatalogueMission,
    stepsDone: readonly boolean[] | undefined,
    state: GameState,
): { current: number; target: number } | null {
    if (!stepsDone?.length) return getMissionProgress(mission, state);
    return { current: stepsDone.filter(Boolean).length, target: stepsDone.length };
}

/** A mission's steps, the done ones struck out and the first not done marked "Next" (MISSIONS-40). */
export function MissionSteps({
    steps,
    done,
}: {
    steps: NonNullable<CatalogueMission['steps']>;
    done: readonly boolean[];
}) {
    const next = done.indexOf(false);
    return (
        <ol className="mission-steps">
            {steps.map((step, i) => (
                <li
                    key={step.id}
                    className={done[i] ? 'is-done' : ''}
                    aria-current={i === next ? 'step' : undefined}
                >
                    {step.label}
                    {i === next && <span className="mission-step-next">Next</span>}
                </li>
            ))}
        </ol>
    );
}
