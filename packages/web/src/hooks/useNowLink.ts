import { useEffect, useRef } from 'react';
import { LINK_GRACE_MS, type StreamStatus } from '../banners/NoGameBanner.js';
import type { NowLink } from '../settings/now-card.js';
import { useLasting } from './useLasting.js';
import type { useLinkStatus } from './useLinkStatus.js';

type LinkStatus = ReturnType<typeof useLinkStatus>['status'];

const nowLinkOf = (s: LinkStatus, stream: StreamStatus): NowLink => ({
    stream,
    live: s.connStatus === 'live',
    pageStale: s.pageIsStale,
    unreadNotice: s.unsupportedGame,
    readingStopped: s.readingStopped !== null,
    gameSilent: s.gameSilent,
    consent: s.consent,
    devices: s.connStatus === 'live' ? s.connectedClients : null,
});

/** What the PC said last, held for LINK_GRACE_MS of a dropped link, so a blip doesn't swap the card at
 * the top of Settings for "Can't reach your PC" and back (SHELL-26, SETTINGS-898). It is the shell's, so
 * Settings opened while the link is down says the same as Settings open all along. */
export function useNowLink(status: LinkStatus, stream: StreamStatus): NowLink {
    const now = nowLinkOf(status, stream);
    const last = useRef<NowLink | null>(null);
    useEffect(() => {
        if (now.live) last.current = now;
    });
    const dropped = !now.live && !now.pageStale;
    const gone = useLasting(dropped, LINK_GRACE_MS);
    return dropped && !gone && last.current !== null ? last.current : now;
}
