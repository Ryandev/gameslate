import { createContext, useContext, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { hashOfHelpQuestion } from '../settings/settings-route.js';
import { launchNoticeOf } from './launch-notice.js';

interface SetupAsk {
    /** how the game that runs is started in its emulator, for the steps to say */
    hint: string | null;
    /** opens the steps on the no-game page; null while that page isn't drawn */
    openHere: RefObject<(() => void) | null>;
}

const SetupAskContext = createContext<SetupAsk>({ hint: null, openHere: { current: null } });

/** Joins the line that says a game was started without Mabel to the steps that say how (SHELL-85). */
export function SetupAskProvider(props: { notice: string | null; children: ReactNode }) {
    const openHere = useRef<(() => void) | null>(null);
    const hint = launchNoticeOf(props.notice)?.hint ?? null;
    const value = useMemo(() => ({ hint, openHere }), [hint]);
    return <SetupAskContext.Provider value={value}>{props.children}</SetupAskContext.Provider>;
}

export const useSetupAsk = (): SetupAsk => useContext(SetupAskContext);

/** Shows the steps: in place where the no-game page is drawn, else those of Settings → Help. */
export function useShowSetup(): () => void {
    const { openHere } = useSetupAsk();
    return () => {
        if (openHere.current) openHere.current();
        else window.location.hash = hashOfHelpQuestion('set-up');
    };
}
