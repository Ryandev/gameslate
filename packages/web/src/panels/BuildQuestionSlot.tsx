import {
    createContext,
    useCallback,
    useContext,
    useLayoutEffect,
    useState,
    type ReactNode,
} from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { useAnswerSince } from '../hooks/useAnswerSince.js';
import { usePlugins } from '../hooks/usePlugins.js';
import { BuildQuestion, questionKey, type AskFacts } from './BuildQuestion.js';
import { useHeldPress, type Held, type HeldPress } from './useHeldPress.js';
import { questionFor } from './buildQuestionRules.js';

/* Which of the two first-run pop-ups (the read question, the build question) is up now, and whether
 * the PC has said if it asks to build, told to what must not be beside them: the tray's Connect
 * card, the toast that offers the .local name, and the spoiler question that comes after
 * (FIRSTRUN-10, 17, 21). Told in the commit, not after the paint, so no frame shows the spoiler
 * question first. */
const AskedContext = createContext<{
    shown: boolean;
    said: boolean;
    set: (which: 'read' | 'build' | 'said', shown: boolean) => void;
}>({
    shown: false,
    said: false,
    set: () => undefined,
});

export function BuildAskedProvider(props: { children: ReactNode }) {
    const [up, setUp] = useState<ReadonlySet<string>>(new Set());
    const set = useCallback((which: string, shown: boolean) => {
        setUp(prev => {
            if (prev.has(which) === shown) return prev;
            const next = new Set(prev);
            if (shown) next.add(which);
            else next.delete(which);
            return next;
        });
    }, []);
    const shown = up.has('read') || up.has('build');
    return (
        <AskedContext.Provider value={{ shown, said: up.has('said'), set }}>
            {props.children}
        </AskedContext.Provider>
    );
}

/** True while one of the first-run pop-ups is up. */
export const useBuildAsked = (): boolean => useContext(AskedContext).shown;

/** True once the PC has said whether it asks to build (an answer, or why not). */
export const useBuildSaid = (): boolean => useContext(AskedContext).said;

/** Tells the shell that this pop-up is up (or that the PC has said) while `shown`. */
export function useTellAsked(which: 'read' | 'build' | 'said', shown: boolean): void {
    const { set } = useContext(AskedContext);
    useLayoutEffect(() => {
        set(which, shown);
        return () => set(which, false);
    }, [which, shown, set]);
}

/* whether the question can be asked of this game at all: it is read, and its plugin builds maps */
export const buildWanted = (m: Pick<AppModel, 'gameId' | 'pack'>, streaming: boolean): boolean =>
    streaming && m.pack?.buildsAssets === true && m.gameId !== null;

/* the key of a question put away with Close; a visit to another page (`hold`) is "opened again":
 * the question, and the Map's own button that is quiet while it counts as asked, come back */
function useAwayUntilHeld(hold: boolean) {
    const away = useState<string | null>(null);
    if (hold && away[0] !== null) away[1](null);
    return away;
}

/* a press the PC's answers change under (each yes alters its list) stays the question pressed, while
 * it goes and after a refusal until Close: what the PC asks meanwhile is a later question
 * (FIRSTRUN-91) */
function pressedOr(
    asking: AskFacts | null,
    held: Held<AskFacts> | null,
    here: boolean,
    gameId: string | null,
): AskFacts | null {
    return held !== null && here && held.facts.game.id === gameId ? held.facts : asking;
}

/** The question where the shell shows it: a pop-up for a page that may answer, while a game is
 * read, never over Settings, Chat or a guide (`hold`), nor beside another pop-up. */
export function BuildQuestionSlot(props: {
    m: Pick<AppModel, 'gameId' | 'gameState' | 'pack' | 'live'>;
    mayChange: boolean;
    streaming: boolean;
    /** another page or pop-up has the player's attention */
    hold: boolean;
}) {
    const { m } = props;
    const wanted = buildWanted(m, props.streaming);
    const api = usePlugins(wanted && props.mayChange, false);
    const fresh = useAnswerSince(wanted ? m.gameId : null, api.data);
    const facts =
        props.mayChange && !props.hold
            ? questionFor({
                  data: wanted && fresh ? api.data : null,
                  gameId: m.gameId,
                  reading: m.gameState !== null,
                  consent: m.live.consent,
              })
            : null;
    /* a Not now the PC could not keep, put away for now, here where the shell reads it (the page
     * opened again asks again): the shell and the pop-up agree it is not up */
    const [away, setAway] = useAwayUntilHeld(props.hold);
    const asked = facts?.kind === 'ask' ? facts : null;
    const asking = asked !== null && away !== questionKey(asked) ? asked : null;
    const press = useHeldPress<AskFacts>();
    const ask = pressedOr(asking, press.held, props.mayChange && !props.hold, m.gameId);
    /* a retry presses what the PC asks now, so a folder agreed by the first try is not agreed twice */
    const retry: HeldPress<AskFacts> = {
        ...press,
        run: (pressedFacts, act) => press.run(asking ?? pressedFacts, act),
    };
    useTellAsked('build', ask !== null);
    /* the PC has said whether it asks: an answer to a request made for this game (not a failed one,
     * which the shell waits out, nor an earlier game's list). Not while a page or pop-up holds it:
     * back on the Map it is said again in the same commit as the question, so no render has it said
     * and not asked */
    useTellAsked('said', wanted && !props.hold && fresh);
    return ask === null ? null : (
        <BuildQuestion
            facts={ask}
            api={api}
            press={retry}
            onAway={() => setAway(questionKey(ask))}
        />
    );
}
