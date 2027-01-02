import {
    createContext,
    useContext,
    useEffect,
    useMemo,
    useRef,
    type ReactNode,
    type RefObject,
} from 'react';
import { hashOfHelpQuestion } from '../settings/settings-route.js';
import { launchNoticeOf } from './launch-notice.js';

interface SetupAsk {
    /** how the game that runs is started in its emulator, for the steps to say */
    hint: string | null;
    /** opens the steps where they are drawn now (the no-game page, Help); null while neither is */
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

/** Says how the steps open on the page drawn now, each time anew: on the PC's own system, whatever was
 * read there before (SHELL-85). */
export function useOpensSetup(open: () => void): void {
    const { openHere } = useSetupAsk();
    useEffect(() => {
        openHere.current = open;
        return () => {
            if (openHere.current === open) openHere.current = null;
        };
    });
}

/** Shows the steps: in place where a page that has them is drawn, else those of Settings → Help. */
export function useShowSetup(): () => void {
    const { openHere } = useSetupAsk();
    return () => {
        if (openHere.current) openHere.current();
        else window.location.hash = hashOfHelpQuestion('set-up');
    };
}
