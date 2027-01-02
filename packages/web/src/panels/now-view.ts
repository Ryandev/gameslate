import { streamStatus } from '../banners/NoGameBanner.js';
import { noPluginsOf } from '../banners/useNoPlugins.js';
import { nowCard, type NowCard, type NowFacts, type NowLink } from '../settings/now-card.js';
import type { SettingsPageProps } from './SettingsSections.js';

/** The card as drawn: what it says, and how many devices are connected (null when not known). */
export interface NowView {
    card: NowCard;
    devices: number | null;
}

/* Settings on its own (a check, a test) goes by its props alone */
function linkOf(p: SettingsPageProps): NowLink {
    const live = p.connStatus === 'live';
    return {
        stream: streamStatus(p.connStatus, p.isGameRunning),
        live,
        pageStale: false,
        unreadNotice: null,
        readingStopped: false,
        gameSilent: false,
        consent: p.consent ?? null,
        devices: live ? p.connectedClients : null,
    };
}

function pluginsOf(p: SettingsPageProps): NowFacts['noPlugins'] {
    if (p.plugins.data !== null) return noPluginsOf(p.plugins.data);
    /* a read lost with the link says nothing of the plugins: the link's own words follow */
    return p.plugins.error !== null && p.connStatus === 'live' ? 'unread' : 'asking';
}

/** What the card at the top of Settings says now. */
export function nowView(props: SettingsPageProps, pcOs: NowFacts['pcOs']): NowView {
    const link = props.now ?? linkOf(props);
    return {
        card: nowCard({
            ...link,
            gameTitle: props.gameTitle ?? props.gameId,
            noPlugins: pluginsOf(props),
            pcOs,
        }),
        devices: link.devices,
    };
}
