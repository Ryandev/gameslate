import type { ConsentState } from '../session/consent-messages.js';
import { consentSpeaksOf } from './ConsentBanners.js';

/* A COPY of the fixed words of the daemon's `launchThroughMabel` (attach/direct-attach.ts):
 * tests/now-card-launch.test.ts fails when either side's words change. */
const LAUNCH_NOTICE =
    /^Launch (.+) through Mabel to read it(?:: in Steam, set its launch options to \S+ run -- %command%(?: \((.+)\))?$)?/s;

/** What the PC's notice says of a game that was started without Mabel. */
interface LaunchNotice {
    title: string;
    /** how this game's emulator is started through Mabel, where the PC knows a way of its own */
    hint: string | null;
}

export function launchNoticeOf(notice: string | null): LaunchNotice | null {
    const [, title, hint = null] = LAUNCH_NOTICE.exec(notice ?? '') ?? [];
    return title === undefined ? null : { title, hint };
}

/** Whether how to set up a game is the way on: the game was started without Mabel, and no line of its
 * own (a pause, a question) says something else about it. */
export const wantsSetUp = (consent: ConsentState | null, notice: string | null): boolean =>
    launchNoticeOf(notice) !== null && !consentSpeaksOf(consent, notice);
