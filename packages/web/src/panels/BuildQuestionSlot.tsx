import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { usePlugins } from '../hooks/usePlugins.js';
import { BuildQuestion } from './BuildQuestion.js';
import { questionFor } from './buildQuestionRules.js';

/* Which of the two first-run pop-ups (the read question, the build question) is up now, told to
 * what must not be beside it: the tray's Connect card and the toast that offers the .local name
 * (FIRSTRUN-10, 17: never two pop-ups at once). */
const AskedContext = createContext<{
    shown: boolean;
    set: (which: 'read' | 'build', shown: boolean) => void;
}>({
    shown: false,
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
    return (
        <AskedContext.Provider value={{ shown: up.size > 0, set }}>
            {props.children}
        </AskedContext.Provider>
    );
}

/** True while one of the first-run pop-ups is up. */
export const useBuildAsked = (): boolean => useContext(AskedContext).shown;

/** Tells the shell that this pop-up is up while `shown`. */
export function useTellAsked(which: 'read' | 'build', shown: boolean): void {
    const { set } = useContext(AskedContext);
    useEffect(() => {
        set(which, shown);
        return () => set(which, false);
    }, [which, shown, set]);
}

/* the PC has not yet said whether it asks: nothing read, and no problem to say why */
const unsaid = (wanted: boolean, api: { data: unknown; error: string | null }) =>
    wanted && api.data === null && api.error === null;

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
    const wanted = props.streaming && m.pack?.buildsAssets === true && m.gameId !== null;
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
    /* the PC has not yet said whether it asks: the spoiler question, which comes after, waits for it
     * (FIRSTRUN-17) */
    useTellAsked('build', ask !== null || (props.mayChange && !props.hold && unsaid(wanted, api)));
    return ask === null ? null : <BuildQuestion facts={ask} api={api} />;
}
