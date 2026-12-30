import {
    createContext,
    useCallback,
    useContext,
    useLayoutEffect,
    useEffect,
    useState,
    type ReactNode,
} from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { useAnswerSince } from '../hooks/useAnswerSince.js';
import { usePlugins } from '../hooks/usePlugins.js';
import { BuildQuestion, questionKey, type AskFacts } from './BuildQuestion.js';
import { useHeldPress, type Held, type HeldPress } from './useHeldPress.js';
import { questionFor } from './buildQuestionRules.js';
import type { PluginsResponse } from '@mabelguide/sdk';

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

/* what is drawn: while a press goes it is the question pressed, since each yes alters the PC's list
 * under it (FIRSTRUN-91); after a refusal it is what the PC offers now, drawn afresh with the
 * reason, so the next press sends exactly what is on the screen, never a newer fact (FIRSTRUN-97) */
function drawnOf(
    asking: AskFacts | null,
    now: AskFacts | null,
    pressed: Held<AskFacts> | null,
): AskFacts | null {
    if (pressed === null) return asking;
    return pressed.busy ? pressed.facts : now;
}

/* a refusal outlives its moment no longer (FIRSTRUN-99): once the question it was said under is gone
 * (the game closed, another screen started the build) or is another game's, it is let go, so it is
 * not said again under a later question. Not while a page or pop-up holds the question away. */
function useLetGoOfStale(
    press: HeldPress<AskFacts>,
    pressed: Held<AskFacts> | null,
    ask: AskFacts | null,
    open: boolean,
): void {
    const { held, clear } = press;
    const stale = open && held !== null && !held.busy && (pressed === null || ask === null);
    useEffect(() => {
        if (stale) clear();
    }, [stale, clear]);
}

/* the press that belongs to this page and game: a refusal is never shown under another game */
const pressedOf = (
    held: Held<AskFacts> | null,
    open: boolean,
    gameId: string | null,
): Held<AskFacts> | null => (open && held?.facts.game.id === gameId ? held : null);

/* the build question as the PC lists it for this page: an ask, or null */
function askFor(
    m: Pick<AppModel, 'gameId' | 'gameState' | 'live'>,
    data: PluginsResponse | null,
    ignoreNo: boolean,
): AskFacts | null {
    const facts = questionFor({
        data,
        gameId: m.gameId,
        reading: m.gameState !== null,
        consent: m.live.consent,
        ignoreNo,
    });
    return facts?.kind === 'ask' ? facts : null;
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
    const open = props.mayChange && !props.hold;
    const data = wanted && fresh ? api.data : null;
    /* a Not now the PC could not keep, put away for now, here where the shell reads it (the page
     * opened again asks again): the shell and the pop-up agree it is not up */
    const [away, setAway] = useAwayUntilHeld(props.hold);
    const asked = open ? askFor(m, data, false) : null;
    const asking = asked !== null && away !== questionKey(asked) ? asked : null;
    const press = useHeldPress<AskFacts>();
    const pressed = pressedOf(press.held, open, m.gameId);
    /* what the PC offers now, the player's no left out: what a refused press draws again */
    const now = pressed !== null ? askFor(m, data, true) : null;
    const ask = drawnOf(asking, now, pressed);
    useLetGoOfStale(press, pressed, ask, open);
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
            press={{ ...press, held: pressed }}
            onAway={() => setAway(questionKey(ask))}
        />
    );
}
