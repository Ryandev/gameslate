import { useEffect, useRef } from 'react';
import { LINK_GRACE_MS, streamStatus } from '../banners/NoGameBanner.js';
import { noPluginsOf } from '../banners/useNoPlugins.js';
import type { SettingsPageProps } from '../panels/SettingsSections.js';
import { nowCard, type NowCard, type NowFacts } from '../settings/now-card.js';
import { useLasting } from './useLasting.js';

/** The card as drawn: what it says, and how many devices are connected (null when not known). */
export interface NowView {
    card: NowCard;
    devices: number | null;
}

function factsOf(p: SettingsPageProps): NowFacts {
    const live = p.connStatus === 'live';
    return {
        /* a page on its own (a check, a test) goes by the link alone */
        stream: p.now?.stream ?? streamStatus(p.connStatus, p.isGameRunning),
        live,
        pageStale: p.now?.pageStale ?? false,
        gameTitle: p.gameTitle ?? p.gameId,
        unreadNotice: p.now?.unreadNotice ?? null,
        readingStopped: p.now?.readingStopped ?? false,
        consent: p.consent ?? null,
        noPlugins: noPluginsOf(p.plugins.data),
    };
}

/** What the card says now. A dropped link keeps what was said last for LINK_GRACE_MS, so a blip
 * doesn't swap it for "Can't reach your PC" and back (SHELL-26, SETTINGS-898). */
export function useNowCard(props: SettingsPageProps): NowView {
    const facts = factsOf(props);
    const now: NowView = {
        card: nowCard(facts),
        devices: facts.live ? props.connectedClients : null,
    };
    const last = useRef<NowView | null>(null);
    useEffect(() => {
        if (facts.live) last.current = now;
    });
    const dropped = !facts.live && !facts.pageStale;
    const gone = useLasting(dropped, LINK_GRACE_MS);
    return dropped && !gone && last.current !== null ? last.current : now;
}
