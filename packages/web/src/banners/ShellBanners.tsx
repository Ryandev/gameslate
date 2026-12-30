import type { ConsentState } from '../session/consent-messages.js';
import type { AppModel } from '../hooks/useAppModel.js';
import type { PairingView } from '@gameslate/sdk';
import { FirstRunQuestions } from './FirstRunQuestions.js';
import { readPopUpFor } from '../panels/readQuestionRules.js';
import { ConnectBanner } from './ConnectBanner.js';
import { FirstBootBanner } from './FirstBootBanner.js';
import { ConsentToast, consentSpeaksOf } from './ConsentBanners.js';
import { RebuildWhileIdle } from './RebuildWhileIdle.js';
import { consentHoldsGame, consentReadingGame } from './ConsentBanners.js';
import { NoGameBanner, type StreamStatus } from './NoGameBanner.js';
import { useNoPlugins } from './useNoPlugins.js';
import { PackProblemBanner } from './PackProblemBanner.js';
import { PairingRefusedBanner } from './PairingRefusedBanner.js';
import { ReadingStoppedLine } from '../ReadingStoppedLine.js';
import { StalePageBanner } from './StalePageBanner.js';
import { UnreadGameBanner } from './UnreadGameBanner.js';
import { unsupportedSentence, versionToSay } from './UnsupportedVersionScreen.js';

const NONE: ConsentState['paused'] = [];

/** The banners under the bar (`readAway`: the read question put away after a failing answer, so the
 * banner's line is the way on, FIRSTRUN-16), on every page: what the page, the PC or the game needs said. */
export function ShellBanners({
    m,
    stream,
    lastPlayed,
    mayChange,
    pairing,
    recheck,
    hold,
    readAway,
    onReadAway,
}: {
    m: AppModel;
    stream: StreamStatus;
    lastPlayed: string | null;
    /** whether this page may change plugins (PAIRING-17) */
    mayChange: boolean;
    /** who this page is to the PC: the Connect card is offered by it (FIRSTRUN-01) */
    pairing: PairingView | undefined;
    /** reads who this page is again (a press the PC refused for want of a primary device) */
    recheck?: () => void;
    /** another page or pop-up has the player's attention: the build question waits */
    hold: boolean;
    readAway: string | null;
    onReadAway: (key: string) => void;
}) {
    const reading = consentReadingGame(m.live.consent);
    const noPlugins = useNoPlugins(stream === 'not-streaming' && m.live.connStatus === 'live');
    const readUp = readPopUpFor({ consent: m.live.consent, mayChange, hold, away: readAway });
    const pausedHere = consentSpeaksOf(m.live.consent, m.live.unsupportedGame);
    /* SHELL-32, 33: in plain words; the page's body says it all when it is the body, and the
     * line under the bar says the sentence where Settings is in front instead */
    const version = versionToSay(m.live);
    const bodySaysIt = version !== null && !m.shell.showGlobalSettings;
    const line = version === null ? m.live.unsupportedGame : unsupportedSentence(version);
    return (
        /* one box with no layout of its own, so the arrow keys and a pad reach the banners' links
         * and buttons (the yellow bar's "How to set up GameSlate", STEAMENTRY-03) */
        <div className="shell-banners" data-banners>
            <ConsentToast
                paused={m.live.consent?.paused ?? NONE}
                onOpenPlugin={m.shell.openPlugin}
            />
            <StalePageBanner stale={m.live.pageIsStale} />
            <FirstBootBanner />
            <ConnectBanner
                pairing={pairing}
                away={m.live.screensAway}
                popUpUp={readUp !== null}
                stream={stream}
                {...(recheck ? { recheck } : {})}
            />
            <PairingRefusedBanner
                reason={m.pairingLink.refused}
                onDismiss={m.pairingLink.dismiss}
            />
            <FirstRunQuestions
                m={m}
                mayChange={mayChange}
                streaming={stream === 'streaming'}
                hold={hold}
                readUp={readUp}
                onReadAway={onReadAway}
            />
            <UnreadGameBanner
                detail={pausedHere || bodySaysIt ? null : line}
                gameRunning={m.live.isGameRunning}
            />
            <ReadingStoppedLine stopped={m.live.readingStopped} onDetails={m.shell.openProblem} />
            <NoGameBanner
                stream={stream}
                connStatus={m.live.connStatus}
                gameUnread={m.live.unsupportedGame !== null}
                pageStale={m.live.pageIsStale}
                lastPlayed={lastPlayed}
                asked={consentHoldsGame(m.live.consent) || reading !== null}
                reading={reading}
                noPlugins={noPlugins}
                onOpenPlugins={() => m.shell.openSettings('plugins')}
            />
            {/* the last game's problems are not this screen's message (SHELL-23) */}
            {stream === 'streaming' && (
                <PackProblemBanner load={m.packLoad} assetProblems={m.assetProblems} />
            )}
            {/* the PC's map build toast (MAP-53), or in its place the rebuild strip in the flow (SHELL-53) */}
            {stream === 'streaming' && <RebuildWhileIdle m={m} mayChange={mayChange} />}
        </div>
    );
}
