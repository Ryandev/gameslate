import {
    createContext,
    useCallback,
    useContext,
    useLayoutEffect,
    useState,
    type ReactNode,
} from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { usePlugins } from '../hooks/usePlugins.js';
import { BuildQuestion } from './BuildQuestion.js';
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
    const facts =
        props.mayChange && !props.hold
            ? questionFor({
                  data: wanted ? api.data : null,
                  gameId: m.gameId,
                  reading: m.gameState !== null,
                  consent: m.live.consent,
              })
            : null;
    const ask = facts?.kind === 'ask' ? facts : null;
    useTellAsked('build', ask !== null);
    /* the PC has said whether it asks (an answer, or why not): the spoiler question may follow */
    /* not while a page or pop-up holds it: back on the Map it is said again in the same commit as the
     * question, so no render has it said and not asked */
    useTellAsked('said', wanted && !props.hold && (api.data !== null || api.error !== null));
    return ask === null ? null : <BuildQuestion facts={ask} api={api} />;
}
