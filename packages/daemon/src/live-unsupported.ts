import type { ServerWsMessage } from '@mabelguide/sdk';
import type { LiveSession } from './live-session.js';
import { unsupportedVersionNotice, type FoundVersion } from './unsupported-version.js';

/** Sets the line saying a running game can't be read, and says whether it changed; with `onlyIf`,
 * only while the line is still that one (a Forget of a Never takes back its own line). `found`
 * is a known game in an unchecked version: its plain words (SHELL-32) go with the line, made
 * here from the core's own list, and are gone with it. */
export function setUnsupported(
    live: LiveSession,
    detail: string | null,
    onlyIf?: string,
    found?: FoundVersion,
): boolean {
    const shown = live.unsupportedBuild;
    if ((onlyIf ?? shown) !== shown) return false;
    const notice = detail !== null && found ? unsupportedVersionNotice(found) : null;
    /* the same line may gain or lose its plain words (an emulator started, or quit) */
    if (detail === shown && JSON.stringify(notice) === JSON.stringify(live.unsupportedVersion))
        return false;
    live.unsupportedBuild = detail;
    live.unsupportedVersion = notice;
    return true;
}

/** What every screen is told when the line changes. */
export function unsupportedFrame(live: LiveSession): ServerWsMessage {
    return {
        type: 'game:unsupported',
        detail: live.unsupportedBuild,
        ...(live.unsupportedVersion ? { version: live.unsupportedVersion } : {}),
    };
}

/** A game streams: the line and its plain words are no longer true. */
export function clearUnsupported(live: LiveSession): void {
    live.unsupportedBuild = null;
    live.unsupportedVersion = null;
}
