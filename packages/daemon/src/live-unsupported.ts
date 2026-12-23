import type { LiveSession } from './live-session.js';

/** Sets the line saying a running game can't be read, and says whether it changed; with `onlyIf`,
 * only while the line is still that one (a Forget of a Never takes back its own line). */
export function setUnsupported(live: LiveSession, detail: string | null, onlyIf?: string): boolean {
    const shown = live.unsupportedBuild;
    if (detail === shown || (onlyIf ?? shown) !== shown) return false;
    live.unsupportedBuild = detail;
    return true;
}
