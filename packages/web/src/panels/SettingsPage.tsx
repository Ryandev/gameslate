import { useState, type ReactNode } from 'react';
import { readSaved, STORAGE_KEYS } from '../appConfig.js';
import { useScrolledIntoView } from '../hooks/useScrolledIntoView.js';
import { NotPaired, PluginsSection } from './PluginsSection.js';
import { AboutSection } from './AboutSection.js';
import { ShareSheet } from './ShareSheet.js';
import {
    AiSection,
    ScreenSection,
    ShareSection,
    StatusSummary,
    type ConnStatus,
    type SettingsPageProps,
} from './SettingsSections.js';

export { type SettingsPageProps } from './SettingsSections.js';

type SectionId = 'connection' | 'plugins' | 'share' | 'screen' | 'ai' | 'about';
const SECTION_IDS: readonly SectionId[] = [
    'connection',
    'plugins',
    'share',
    'screen',
    'ai',
    'about',
];
const isSectionId = (v: unknown): v is SectionId => SECTION_IDS.some(id => id === v);

/* which sections were open, per device; Connection opens by itself while the PC or the game
 * isn't connected (SETTINGS-03) */
function useOpenSections(connStatus: ConnStatus, isGameRunning: boolean) {
    const [open, setOpen] = useState<ReadonlySet<SectionId>>(() => {
        const saved = readSaved(STORAGE_KEYS.settingsOpen);
        const ids = Array.isArray(saved) ? saved.filter(isSectionId) : [];
        if (connStatus !== 'live' || !isGameRunning) ids.push('connection');
        return new Set(ids);
    });
    const toggle = (id: SectionId) => {
        const next = new Set(open);
        if (!next.delete(id)) next.add(id);
        setOpen(next);
        localStorage.setItem(STORAGE_KEYS.settingsOpen, JSON.stringify([...next]));
    };
    return { isOpen: (id: SectionId) => open.has(id), toggle };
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

function TokenField(props: SettingsPageProps) {
    return (
        <input
            className="fm-input"
            type="password"
            aria-label="Server access token"
            value={props.pairingToken}
            onChange={e => props.onChangePairingToken(e.currentTarget.value.trim())}
            placeholder="Enter server token"
        />
    );
}

const CONN_BADGE: Record<ConnStatus, string> = {
    live: 'Connected',
    connecting: 'Connecting',
    offline: 'Offline',
    unauthorized: 'Token needed',
};

/** Settings, behind the bar's cog: connection, plugins, sharing, this screen, the AI and About, each a
 * section that opens in place (docs/game-skins.md); the QR code opens in a pop-up. */
export function SettingsPage(props: SettingsPageProps) {
    const { isOpen, toggle } = useOpenSections(props.connStatus, props.isGameRunning);
    const [showQr, setShowQr] = useState(false);
    const plugins = props.plugins.data?.plugins.length;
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
            {showQr && <ShareSheet onClose={() => setShowQr(false)} />}
            {card(
                'connection',
                'Connection',
                CONN_BADGE[props.connStatus],
                <>
                    <StatusSummary {...props} />
                    {props.connStatus === 'unauthorized' && <TokenField {...props} />}
                    {/* SETTINGS-04: only when the daemon says so: not loaded yet isn't unpaired */}
                    {props.plugins.data?.paired === false && <NotPaired />}
                </>,
            )}
            {card(
                'plugins',
                'Plugins',
                plugins === undefined ? undefined : String(plugins),
                <PluginsSection api={props.plugins} gameId={props.gameId} />,
            )}
            {card(
                'share',
                'Share with another device',
                undefined,
                <ShareSection onShowQr={() => setShowQr(true)} />,
            )}
            {card(
                'screen',
                'This screen',
                props.stayAwakeOn ? 'Awake' : undefined,
                <ScreenSection {...props} />,
            )}
            {card('ai', 'Chat AI', undefined, <AiSection {...props} />)}
            {card(
                'about',
                'About',
                undefined,
                <AboutSection plugins={props.plugins.data?.plugins} />,
            )}
        </div>
    );
}
