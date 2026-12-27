import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { usePlugins } from '../hooks/usePlugins.js';
import { BuildQuestion } from './BuildQuestion.js';
import { questionFor } from './buildQuestionRules.js';

/* Whether the build question's pop-up is up now, told to what must not be beside it: the tray's
 * Connect card and the toast that offers the .local name (FIRSTRUN-10: never two pop-ups at once). */
const AskedContext = createContext<{ shown: boolean; set: (shown: boolean) => void }>({
    shown: false,
    set: () => undefined,
});

export function BuildAskedProvider(props: { children: ReactNode }) {
    const [shown, set] = useState(false);
    return <AskedContext.Provider value={{ shown, set }}>{props.children}</AskedContext.Provider>;
}

/** True while the build question's pop-up is up. */
export const useBuildAsked = (): boolean => useContext(AskedContext).shown;

function useTellAsked(shown: boolean): void {
    const { set } = useContext(AskedContext);
    useEffect(() => {
        set(shown);
        return () => set(false);
    }, [shown, set]);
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
    useTellAsked(ask !== null);
    return ask === null ? null : <BuildQuestion facts={ask} api={api} />;
}
