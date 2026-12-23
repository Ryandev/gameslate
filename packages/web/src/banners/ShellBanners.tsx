import type { AppModel } from '../hooks/useAppModel.js';
import { FirstBootBanner } from './FirstBootBanner.js';
import { MapsBuildToastSlot } from './MapsBuildToast.js';
import { NoGameBanner, type StreamStatus } from './NoGameBanner.js';
import { PackProblemBanner } from './PackProblemBanner.js';
import { PairingRefusedBanner } from './PairingRefusedBanner.js';
import { ReadingStoppedLine } from '../ReadingStoppedLine.js';
import { StalePageBanner } from './StalePageBanner.js';
import { UnreadGameBanner } from './UnreadGameBanner.js';

/** The banners under the bar, on every page: what the page, the PC or the game needs said. */
export function ShellBanners({
    m,
    stream,
    lastPlayed,
}: {
    m: AppModel;
    stream: StreamStatus;
    lastPlayed: string | null;
}) {
    return (
        <>
            <StalePageBanner stale={m.live.pageIsStale} />
            <FirstBootBanner />
            <PairingRefusedBanner
                reason={m.pairingLink.refused}
                onDismiss={m.pairingLink.dismiss}
            />
            <UnreadGameBanner detail={m.live.unsupportedGame} gameRunning={m.live.isGameRunning} />
            <ReadingStoppedLine stopped={m.live.readingStopped} onDetails={m.shell.openProblem} />
            <NoGameBanner
                stream={stream}
                connStatus={m.live.connStatus}
                gameUnread={m.live.unsupportedGame !== null}
                pageStale={m.live.pageIsStale}
                lastPlayed={lastPlayed}
            />
            {/* the last game's problems are not this screen's message (SHELL-23) */}
            {stream === 'streaming' && (
                <PackProblemBanner load={m.packLoad} assetProblems={m.assetProblems} />
            )}
            {/* the PC's map build, in the notification area on every page (MAP-53) */}
            {stream === 'streaming' && <MapsBuildToastSlot m={m} />}
        </>
    );
}
