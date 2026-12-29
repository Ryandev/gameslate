/* Which of Chat AI's steps are open, and when the key step may close (SETTINGS-837, 842). */
import { useEffect, useRef, useState } from 'react';
import { AI_KIND_INFO, endpointId, hasNeededKey, type LlmSettings } from '../ai/ai-settings.js';
import { uncheckedReason, type ModelList } from '../ai/llm-stream.js';
import { insecureServerProblem } from '../connection/secure-page.js';
import { isCompleteAddress } from '../hooks/useKeyCheck.js';
import type { StepState } from './AiStep.js';
import type { ChoiceMade } from './ChoiceRows.js';

type StepId = 'kind' | 'key' | 'model' | 'limit';

/**
 * Which steps are open (SETTINGS-837): one that still needs an answer, its partner until both have
 * one, and one the player holds open. A row an arrow key passes, or a letter typed, holds its step
 * (there may be more to come); a tap, Enter, or Done lets it close.
 */
export function useSteps(done: { connected: boolean; chosen: boolean }) {
    const [held, setHeld] = useState<ReadonlySet<StepId>>(new Set());
    const hold = (id: StepId) => setHeld(prev => new Set(prev).add(id));
    const release = (id: StepId) => setHeld(prev => new Set([...prev].filter(h => h !== id)));
    const settle = (id: StepId, how: ChoiceMade) => (how === 'picked' ? release(id) : hold(id));
    const stateOf = (id: StepId): StepState => {
        const finished = id === 'kind' || id === 'key' ? done.connected : done.chosen;
        return {
            open: !finished || held.has(id),
            onChange: () => hold(id),
            onDone: finished ? () => release(id) : undefined,
        };
    };
    return { hold, release, settle, stateOf };
}
export type Steps = ReturnType<typeof useSteps>;

/** Whether the provider's answer is about this key, and good. */
const works = (models: ModelList | null) =>
    models?.kind === 'listed' && models.keyUnchecked === undefined;

/**
 * Whether the key step has its answer (SETTINGS-842): the provider took the key, or the player went
 * on without the check (`accept`). One this device already held when the page opened counts too, so
 * a finished setup opens finished, unless the provider refuses it. `unsure`: the check couldn't be
 * made, and the player hasn't said to go on. `checking`: it hasn't answered yet.
 */
export function useConnected(s: LlmSettings, models: ModelList | null) {
    const ready =
        isCompleteAddress(s.baseUrl) && hasNeededKey(s) && insecureServerProblem(s) === null;
    const id = endpointId(s);
    const [accepted, setAccepted] = useState(ready ? id : null);
    const taken = works(models);
    useEffect(() => {
        if (taken) setAccepted(id);
    }, [taken, id]);
    const refused = models?.kind === 'unlisted' && models.refused === true;
    const connected = ready && !refused && (taken || accepted === id);
    return {
        connected,
        checking: ready && models === null,
        unsure: ready && !connected && uncheckedReason(models) !== null,
        accept: () => setAccepted(id),
    };
}

/**
 * The key step while it is typed in. A key being typed holds it, and only the provider taking the
 * key closes it by itself: a check that couldn't be made would close it under a key half typed, and
 * the rest would land in the next step's field, in clear. A server that may take a key but answers
 * without one waits for Done or Enter.
 */
export function useKeyStep(p: {
    settings: LlmSettings;
    models: ModelList | null;
    steps: Steps;
    connection: ReturnType<typeof useConnected>;
    /** hands on an address still being typed, and gives the settings with it */
    commit: () => LlmSettings;
}) {
    const { settings: s, steps, connection } = p;
    const closesItself = AI_KIND_INFO[s.kind].key === 'required';
    const edited = useRef(false);
    const taken = works(p.models);
    const { release } = steps;
    useEffect(() => {
        if (!taken || !edited.current || !closesItself) return;
        edited.current = false;
        release('key');
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `release` only sets state; it is new each render
    }, [taken, closesItself]);
    /** Done or Enter: the player has finished here, checked or not */
    const finish = () => {
        /* an address handed on just now has yet to be checked */
        const same = endpointId(p.commit()) === endpointId(s);
        if (connection.unsure && same) connection.accept();
        steps.release('key');
    };
    const state = steps.stateOf('key');
    const { checking } = connection;
    const canFinish = connection.unsure || connection.connected;
    /* Done stays where it was while a new check runs: leaving the address field starts one, and the
     * tap that left it may be on Done */
    const [offered, setOffered] = useState(false);
    useEffect(() => {
        if (!checking) setOffered(canFinish);
    }, [checking, canFinish]);
    return {
        state: { ...state, onDone: canFinish || (checking && offered) ? finish : undefined },
        finish,
        onEdit: () => {
            edited.current = true;
            steps.hold('key');
        },
        onFocus: closesItself ? undefined : () => steps.hold('key'),
        /** another AI: nothing typed for the last one holds its step */
        reset: () => {
            edited.current = false;
            setOffered(false);
            steps.release('key');
        },
    };
}
