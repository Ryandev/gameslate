import type { ObjectiveView } from '@mabelguide/sdk';
import type { Counts } from './prompt-omissions.js';
import type { SpoilerScope } from '../spoilers/spoiler-scope.js';
import type { StageObjective } from './prompt-state.js';

/*
 * The chat's game facts as the player's spoiler level allows them (SPOILERS-15), cut before the
 * prompt is built: the model is never asked to keep a secret. Below level 3 a fact naming
 * something unseen goes; a flag not set, an objective not done and an item not read go too. Level
 * 2 may say how many were kept back ("how many are left, not what"); level 1 says nothing.
 */

export interface PromptFacts {
    flags: Record<string, boolean>;
    allObjectives: Record<string, ObjectiveView>;
    stage: readonly StageObjective[];
    progressFacts: readonly string[] | undefined;
    inventoryUnread: readonly string[] | undefined;
}

const seenStatus = (s: ObjectiveView) => s === 'complete' || s === 'failed';

/** The facts a level lets the prompt name, and (level 2) how many it kept back. */
export function promptFactsFor(
    facts: PromptFacts,
    scope: SpoilerScope,
): { facts: PromptFacts; keptBack: Counts } {
    if (scope.level === 'all') return { facts, keptBack: {} };
    const flags = Object.entries(facts.flags).filter(([, set]) => set);
    const objectives = Object.entries(facts.allObjectives).filter(([, s]) => seenStatus(s));
    const stage = facts.stage.filter(
        o => seenStatus(o.status) || (scope.level === 'left' && !scope.namesUnseen(o.label)),
    );
    const progressFacts = facts.progressFacts?.filter(f => !scope.namesUnseen(f));
    const kept: Counts = {
        flags: Object.keys(facts.flags).length - flags.length,
        objectives:
            Object.keys(facts.allObjectives).length -
            objectives.length +
            (facts.stage.length - stage.length),
        facts: (facts.progressFacts?.length ?? 0) - (progressFacts?.length ?? 0),
        items: facts.inventoryUnread?.length ?? 0,
    };
    return {
        facts: {
            flags: Object.fromEntries(flags),
            allObjectives: Object.fromEntries(objectives),
            stage,
            progressFacts,
            inventoryUnread: facts.inventoryUnread === undefined ? undefined : [],
        },
        keptBack: scope.level === 'left' ? kept : {},
    };
}
