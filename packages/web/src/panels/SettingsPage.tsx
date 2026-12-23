import { useEffect, useState, type ReactNode } from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { postConsentAnswer } from '../session/consent-answer.js';
import { readSaved, STORAGE_KEYS } from '../settings/appConfig.js';
import { limitNeeded } from '../ai/ai-settings.js';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { PluginsSection } from './PluginsSection.js';
import { AboutSection } from './AboutSection.js';
import { ReadingKeySection } from './ReadingKeySection.js';
import { ShareSheet } from './ShareSheet.js';
import { shareAddressLink, shareLink, useNetwork } from './NetworkSwitch.js';
import { SpoilerSection } from './SpoilerSection.js';
import { DiscLine, useDisc } from './DiscLine.js';
import { UpdatesSection, UpdatesUnread, useUpdates } from './UpdatesSection.js';
import { UninstallSection } from './UninstallSection.js';
import { mayChangeOf } from '../hooks/usePairing.js';
import { updateBadge } from '../connection/updates.js';
import {
    AiSection,
    ScreenSection,
    ShareSection,
    StatusSummary,
    type ConnStatus,
    type SettingsPageProps,
} from './SettingsSections.js';

export { type SettingsPageProps } from './SettingsSections.js';

/** What the shell tells Settings beyond its prefs: where a stopped line or a pause's link opened it, and the PC's first-time read prompt. */
export function shellSettingsProps(
    m: AppModel,
): Pick<SettingsPageProps, 'problemFocus' | 'consent' | 'pluginFocus' | 'onAnswerConsent'> {
    return {
        problemFocus: m.shell.problemFocus,
        consent: m.live.consent,
        pluginFocus: m.shell.pluginFocus,
        onAnswerConsent: postConsentAnswer,
    };
}

/* the plugins section's share of Settings' props (SETTINGS-107, 115) */
const consentOf = (p: SettingsPageProps) => ({
    consent: p.consent ?? null,
    onAnswerConsent: p.onAnswerConsent,
    focusPluginId: p.pluginFocus?.pluginId ?? null,
    focusSeq: p.pluginFocus?.seq,
});

type SectionId =
    | 'connection'
    | 'plugins'
    | 'share'
    | 'screen'
    | 'spoilers'
    | 'ai'
    | 'reading'
    | 'updates'
    | 'about'
    | 'uninstall';
const SECTION_IDS: readonly SectionId[] = [
    'connection',
    'plugins',
    'share',
    'screen',
    'spoilers',
    'ai',
    'reading',
    'updates',
    'about',
    'uninstall',
];
const isSectionId = (v: unknown): v is SectionId => SECTION_IDS.some(id => id === v);

/* which sections were open, per device; Connection opens by itself while the PC or the game
 * isn't connected (SETTINGS-03), and Chat AI while its usage limit isn't chosen (SETTINGS-36) */
function useOpenSections(
    { connStatus, isGameRunning, problemFocus, pluginFocus }: SettingsPageProps,
    aiNeedsLimit: boolean,
) {
    const [open, setOpen] = useState<ReadonlySet<SectionId>>(() => {
        const saved = readSaved(STORAGE_KEYS.settingsOpen);
        const ids = Array.isArray(saved) ? saved.filter(isSectionId) : [];
        if (connStatus !== 'live' || !isGameRunning) ids.push('connection');
        if (aiNeedsLimit) ids.push('ai');
        return new Set(ids);
    });
    /* REPORTS-25: a stopped line's Details opens About, each tap; not kept, as it wasn't the
     * player's choice */
    const [focusOpened, setFocusOpened] = useState(false);
    const focusSeq = problemFocus?.seq;
    useEffect(() => {
        if (focusSeq !== undefined) setFocusOpened(true);
    }, [focusSeq]);
    /* SETTINGS-115: a pause's link opens Plugins, each tap; not kept, as it wasn't the player's choice */
    const [pluginsOpened, setPluginsOpened] = useState(false);
    const pluginSeq = pluginFocus?.seq;
    useEffect(() => {
        if (pluginSeq !== undefined) setPluginsOpened(true);
    }, [pluginSeq]);
    const toggle = (id: SectionId) => {
        if (id === 'plugins' && pluginsOpened) {
            setPluginsOpened(false);
            if (!open.has(id)) return;
        }
        if (id === 'about' && focusOpened) {
            setFocusOpened(false);
            if (!open.has(id)) return;
        }
        const next = new Set(open);
        if (!next.delete(id)) next.add(id);
        setOpen(next);
        localStorage.setItem(STORAGE_KEYS.settingsOpen, JSON.stringify([...next]));
    };
    return {
        isOpen: (id: SectionId) =>
            open.has(id) || (id === 'about' && focusOpened) || (id === 'plugins' && pluginsOpened),
        toggle,
    };
}

function SettingsCard(props: {
    id: SectionId;
    title: string;
    badge?: string;
    open: boolean;
    onToggle: () => void;
    children: ReactNode;
}) {
    const ref = useScrolledIntoView<HTMLElement>(props.open);
    return (
        <section ref={ref} className={`ref-acc settings-card ${props.open ? 'is-open' : ''}`}>
            <button
                type="button"
                className="ref-acc-head"
                aria-expanded={props.open}
                aria-controls={`settings-${props.id}`}
                onClick={props.onToggle}
            >
                <span className="ref-acc-title">{props.title}</span>
                {props.badge && <span className="ref-acc-badge">{props.badge}</span>}
                <span className="ref-acc-chev" aria-hidden="true" />
            </button>
            {props.open && (
                <div id={`settings-${props.id}`} className="settings-card-body">
                    {props.children}
                </div>
            )}
        </section>
    );
}

const CONN_BADGE: Record<ConnStatus, string> = {
    live: 'Connected',
    connecting: 'Connecting',
    offline: 'Offline',
};

/** Share with another device's state: the switch, the links another device opens, and whether
 * the QR code's pop-up is open. */
function useShare() {
    const [showQr, setShowQr] = useState(false);
    const { network, set: setNetwork } = useNetwork();
    const link = shareLink(network.view);
    const addressLink = shareAddressLink(network.view);
    /* a sheet closed by the switch going off doesn't open again by itself when it's back on */
    useEffect(() => {
        if (link === null) setShowQr(false);
    }, [link]);
    return { network, setNetwork, link, addressLink, showQr, setShowQr };
}

/** Settings, behind the bar's cog: connection, plugins, sharing, this screen, spoilers, the AI, how to read
 * the marks and About, each a section that opens in place (docs/game-skins.md); the QR code opens
 * in a pop-up. */
export function SettingsPage(props: SettingsPageProps) {
    const aiNeedsLimit = limitNeeded(props.llmSettings);
    const { isOpen, toggle } = useOpenSections(props, aiNeedsLimit);
    const share = useShare();
    const disc = useDisc(props.connStatus === 'live');
    const plugins = props.plugins.data?.plugins;
    /* only the tester's build has an updater (UPDATES-08) */
    const updates = useUpdates();
    const mayChange = mayChangeOf(props.pairing.view);
    const card = (id: SectionId, title: string, badge: string | undefined, body: ReactNode) => (
        <SettingsCard
            id={id}
            title={title}
            badge={badge}
            open={isOpen(id)}
            onToggle={() => toggle(id)}
        >
            {body}
        </SettingsCard>
    );
    return (
        <div className="settings-page">
            {props.titleStrip}
            {share.showQr && share.link !== null && (
                <ShareSheet
                    url={share.link}
                    addressLink={share.addressLink}
                    onClose={() => share.setShowQr(false)}
                />
            )}
            {card(
                'connection',
                'Connection',
                CONN_BADGE[props.connStatus],
                <>
                    <StatusSummary {...props} />
                    <DiscLine disc={disc} show="read" live={props.connStatus === 'live'} />
                </>,
            )}
            {card(
                'plugins',
                'Plugins',
                plugins === undefined ? undefined : String(plugins.length),
                <PluginsSection
                    api={props.plugins}
                    gameId={props.gameId}
                    mayChange={mayChange}
                    {...consentOf(props)}
                />,
            )}
            {card(
                'share',
                'Share with another device',
                undefined,
                <ShareSection
                    {...share}
                    onShowQr={() => share.setShowQr(true)}
                    disc={disc}
                    pairing={props.pairing}
                />,
            )}
            {card(
                'screen',
                'This screen',
                props.stayAwakeOn ? 'Awake' : undefined,
                <ScreenSection {...props} />,
            )}
            {card('spoilers', 'Spoilers', undefined, <SpoilerSection {...props.spoilers} />)}
            {card(
                'ai',
                'Chat AI',
                aiNeedsLimit ? 'Limit needed' : undefined,
                <AiSection {...props} />,
            )}
            {card('reading', 'How to read GameSlate', undefined, <ReadingKeySection />)}
            {updatesCard(updates, card, mayChange)}
            {card('about', 'About', undefined, <AboutOf {...props} />)}
            {card('uninstall', 'Uninstall GameSlate', undefined, <UninstallSection />)}
        </div>
    );
}

/* About, with a plugin's own words on the PC's page (REPORTS-26), opened at the problem a stopped
 * line's Details named (REPORTS-25) */
function AboutOf(props: SettingsPageProps) {
    return (
        <AboutSection
            plugins={props.plugins.data?.plugins}
            onThePc={props.pairing.view?.asker === 'pc'}
            focus={props.problemFocus ?? null}
        />
    );
}

/* Updates, in the tester's build only (UPDATES-08); a PC that didn't answer shows why, since a
 * hidden card would read as "no updater" */
function updatesCard(
    updates: ReturnType<typeof useUpdates>,
    card: (id: 'updates', title: string, badge: string | undefined, body: ReactNode) => ReactNode,
    mayChange: boolean | undefined,
): ReactNode {
    const { data, error } = updates;
    if (data === null)
        return error === null
            ? null
            : card('updates', 'Updates', undefined, <UpdatesUnread error={error} />);
    if (!data.updater) return null;
    return card(
        'updates',
        'Updates',
        updateBadge(data.status),
        <UpdatesSection view={data} error={error} act={updates.act} mayChange={mayChange} />,
    );
}
