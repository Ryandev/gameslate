import type { ServerLlmStatus } from '@gameslate/sdk';
import { useMemo, useState } from 'react';
import type { ChatOptions, PanelId, PanelVisibility, SharePreset } from '../appConfig.js';
import { offeredSharePreset, sharePresetsFor } from './sharePresets.js';
import {
    IconBook,
    IconChat,
    IconCheck,
    IconClose,
    IconCopy,
    IconMap,
    IconMissions,
    IconPack,
    IconSun,
} from '../icons.js';
import type { LlmProviderId, LlmSettings } from '../llm.js';
import { formatQuotaWait } from '../llm-stream.js';
import { encodeQrMatrix } from '../qr.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { OptionToggle } from './PanelChrome.js';
import { PluginsSection } from './PluginsSection.js';

export type ConnStatus = 'connecting' | 'live' | 'offline' | 'unauthorized';

interface GlobalSettingsModalProps {
    onClose: () => void;
    connStatus: ConnStatus;
    isGameRunning: boolean;
    gameId: string | null;
    gameTitle: string | undefined;
    connectedClients: number;
    panels: PanelVisibility;
    panelAvailable: (p: PanelId) => boolean;
    onChangePanels: (next: PanelVisibility) => void;
    sharePreset: SharePreset;
    onChangeSharePreset: (next: SharePreset) => void;
    stayAwakeOn: boolean;
    onToggleStayAwake: () => void;
    pairingToken: string;
    onChangePairingToken: (next: string) => void;
    llmSettings: LlmSettings;
    onChangeLlmSettings: (next: LlmSettings) => void;
    serverLlm: ServerLlmStatus;
    chatOptions: ChatOptions;
    onChangeChatOptions: (next: ChatOptions) => void;
    showAdvancedAi: boolean;
    onToggleAdvancedAi: () => void;
    registryUrl: string;
    onChangeRegistryUrl: (next: string) => void;
    plugins: PluginsApi;
}

const PANEL_ROWS = [
    ['map', 'Map', 'Interactive floorplan, Nudge & live Wayfind', IconMap],
    ['inventory', 'Inventory', 'Keys, masks, upgrades & equipped gear', IconPack],
    ['missions', 'Missions', 'Main quests, stage goals & side quests', IconMissions],
    ['reference', 'Quick Reference', 'Ocarina songs, cycle & form notes', IconBook],
    ['chat', 'Chat', 'Spoiler-gated AI companion & route plotting', IconChat],
] as const;

const PROVIDER_DEFAULT_MODELS: Record<LlmProviderId, string> = {
    anthropic: 'claude-sonnet-5-5',
    gemini: 'gemini-2.5-flash',
    openrouter: 'google/gemini-2.5-flash',
};

function isProvider(v: string): v is LlmProviderId {
    return v in PROVIDER_DEFAULT_MODELS;
}

function statusLabel(p: GlobalSettingsModalProps): string {
    if (p.connStatus === 'unauthorized') return 'Access token required';
    if (p.connStatus !== 'live') return 'Offline · Reconnecting';
    if (p.isGameRunning) return `Live · ${p.gameTitle ?? p.gameId}`;
    if (p.gameId) return `Idle · Last played ${p.gameTitle ?? p.gameId}`;
    return 'Connected · Waiting for game';
}

function StatusSummary(props: GlobalSettingsModalProps) {
    const { connStatus, isGameRunning, connectedClients } = props;
    return (
        <div className="status-summary-box">
            <div className="status-summary-left">
                <span
                    className={`conn-dot ${connStatus === 'live' ? (isGameRunning ? 'live' : 'idle') : 'off'}`}
                />
                <span>{statusLabel(props)}</span>
            </div>
            <span className="screens-count-mono">
                {connectedClients} {connectedClients === 1 ? 'screen' : 'screens'}
            </span>
        </div>
    );
}

export function PanelToggles(
    props: Pick<GlobalSettingsModalProps, 'panels' | 'panelAvailable' | 'onChangePanels'>,
) {
    const { panels } = props;
    return (
        <div className="settings-section">
            <div className="sec-kicker">
                <span>Panels on This Screen</span>
                <span>Separate views</span>
            </div>
            <div className="panel-toggles-list">
                {PANEL_ROWS.filter(([id]) => props.panelAvailable(id)).map(
                    ([id, title, desc, Icon]) => {
                        const isOn = panels[id];
                        return (
                            <button
                                key={id}
                                type="button"
                                className={`panel-toggle-row ${isOn ? 'on' : ''}`}
                                onClick={() => props.onChangePanels({ ...panels, [id]: !isOn })}
                            >
                                <div className="panel-toggle-meta">
                                    <span className="panel-toggle-title">
                                        <Icon />
                                        <span>{title}</span>
                                    </span>
                                    <span className="panel-toggle-desc">{desc}</span>
                                </div>
                                <span className={`chk ${isOn ? 'on' : ''}`}>
                                    {isOn ? <IconCheck /> : null}
                                </span>
                            </button>
                        );
                    },
                )}
            </div>
        </div>
    );
}

function QrCode(props: { url: string; modules: boolean[][] }) {
    const { modules } = props;
    const size = modules.length + 6;
    return (
        <div className="qr-svg-wrap" title={props.url}>
            <svg
                viewBox={`-3 -3 ${size} ${size}`}
                width="118"
                height="118"
                shape-rendering="crispEdges"
            >
                <rect x="-3" y="-3" width={size} height={size} fill="#FCFBF8" rx="2" />
                {modules.map((row, y) =>
                    row.map((dark, x) =>
                        dark ? (
                            <rect
                                key={`${x}-${y}`}
                                x={x}
                                y={y}
                                width="1"
                                height="1"
                                fill="#181715"
                            />
                        ) : null,
                    ),
                )}
            </svg>
        </div>
    );
}

function ShareSection(props: GlobalSettingsModalProps) {
    const sharePreset = offeredSharePreset(props.sharePreset, props.panelAvailable);
    const [copiedLink, setCopiedLink] = useState(false);
    const shareUrl = useMemo(() => {
        const base = `${window.location.origin}${window.location.pathname}`;
        if (sharePreset === 'all') return base;
        return `${base}#panels=${sharePreset}`;
    }, [sharePreset]);
    const qrModules = useMemo(() => {
        try {
            return encodeQrMatrix(shareUrl);
        } catch {
            return null;
        }
    }, [shareUrl]);
    const presets = sharePresetsFor(props.panelAvailable);
    return (
        <div className="settings-section">
            <div className="sec-kicker">
                <span>Open on Another Screen</span>
                <span>Phone / Tablet</span>
            </div>
            <div className="qr-card">
                <div className="qr-card-controls">
                    <div className="preset-pills">
                        {presets.map(([preset, label]) => (
                            <button
                                key={preset}
                                type="button"
                                className={`d-pill ${sharePreset === preset ? 'active' : ''}`}
                                onClick={() => props.onChangeSharePreset(preset)}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    <p className="qr-help">
                        Scan to open GameSlate directly with the selected panel enabled on your
                        second device.
                    </p>
                    <div className="qr-actions-row">
                        <button
                            type="button"
                            className="tool-btn"
                            onClick={() => {
                                /* clipboard access can be refused (insecure origin); the button just stays as is */
                                navigator.clipboard.writeText(shareUrl).then(
                                    () => {
                                        setCopiedLink(true);
                                        window.setTimeout(() => setCopiedLink(false), 1800);
                                    },
                                    () => undefined,
                                );
                            }}
                        >
                            <IconCopy />
                            <span>{copiedLink ? 'Copied' : 'Copy link'}</span>
                        </button>
                        <button
                            type="button"
                            className={`tool-btn ${props.stayAwakeOn ? 'active' : ''}`}
                            onClick={props.onToggleStayAwake}
                        >
                            <IconSun />
                            <span>{props.stayAwakeOn ? 'Awake: On' : 'Keep awake'}</span>
                        </button>
                    </div>
                </div>
                {qrModules && <QrCode url={shareUrl} modules={qrModules} />}
            </div>
        </div>
    );
}

function aiLabel(p: GlobalSettingsModalProps): string {
    const { llmSettings, chatOptions, serverLlm } = p;
    if (llmSettings.apiKey.trim()) {
        const fast = chatOptions.fastMode && llmSettings.provider === 'anthropic';
        return `Browser key (${fast ? 'Haiku 4.5' : llmSettings.provider})`;
    }
    if (serverLlm.available) {
        const model = chatOptions.fastMode ? 'Claude Haiku 4.5' : 'Claude Sonnet 5.5';
        return `${model} (${serverLlm.account ?? 'server'})`;
    }
    return 'Offline hints only';
}

function QuotaBox(props: { quota: NonNullable<ServerLlmStatus['quota']> }) {
    const { quota } = props;
    const tone =
        quota.status === 'rate_limited'
            ? 'is-limited'
            : quota.status === 'warning'
              ? 'is-warn'
              : '';
    return (
        <div className={`ai-quota-box ${tone}`}>
            <span>
                {quota.status === 'rate_limited'
                    ? `Limit reached (${quota.limitingWindow ?? '5-hour'}) · Resets in ${formatQuotaWait(quota.blockedUntil)}`
                    : `Quota healthy`}
            </span>
            {quota.utilization5h !== undefined && (
                <span>
                    5h: {Math.round(quota.utilization5h * 100)}%
                    {quota.utilization7d !== undefined
                        ? ` · 7d: ${Math.round(quota.utilization7d * 100)}%`
                        : ''}
                </span>
            )}
        </div>
    );
}

function AdvancedAiFields(props: GlobalSettingsModalProps) {
    const { llmSettings, onChangeLlmSettings } = props;
    return (
        <div className="advanced-ai-fields">
            <select
                className="fm-input"
                value={llmSettings.provider}
                onChange={e => {
                    const provider = e.currentTarget.value;
                    if (!isProvider(provider)) return;
                    onChangeLlmSettings({
                        ...llmSettings,
                        provider,
                        model: PROVIDER_DEFAULT_MODELS[provider],
                    });
                }}
            >
                <option value="anthropic">Anthropic Claude</option>
                <option value="gemini">Google Gemini</option>
                <option value="openrouter">OpenRouter</option>
            </select>
            <input
                className="fm-input"
                type="text"
                value={llmSettings.model}
                onChange={e =>
                    onChangeLlmSettings({ ...llmSettings, model: e.currentTarget.value })
                }
                placeholder="Model ID"
            />
            <input
                className="fm-input"
                type="password"
                value={llmSettings.apiKey}
                onChange={e =>
                    onChangeLlmSettings({ ...llmSettings, apiKey: e.currentTarget.value })
                }
                placeholder={
                    props.serverLlm.available
                        ? 'Leave blank to use server Claude account'
                        : 'Optional browser API key'
                }
            />
            <input
                className="fm-input"
                type="text"
                value={props.registryUrl}
                onChange={e => props.onChangeRegistryUrl(e.currentTarget.value.trim())}
                placeholder="/registry"
            />
        </div>
    );
}

function AiSection(props: GlobalSettingsModalProps) {
    const { serverLlm, llmSettings, chatOptions } = props;
    const quota = serverLlm.quota;
    return (
        <div className="settings-section">
            <div className="ai-status-line">
                <span>
                    AI: <strong>{aiLabel(props)}</strong>
                </span>
                <button type="button" className="text-link-btn" onClick={props.onToggleAdvancedAi}>
                    {props.showAdvancedAi ? 'Hide override' : 'Custom key'}
                </button>
            </div>
            <OptionToggle
                label="Fast AI responses (Haiku 4.5)"
                checked={Boolean(chatOptions.fastMode)}
                onToggle={() =>
                    props.onChangeChatOptions({ ...chatOptions, fastMode: !chatOptions.fastMode })
                }
            />
            {serverLlm.available &&
                quota &&
                quota.status !== 'unknown' &&
                !llmSettings.apiKey.trim() && <QuotaBox quota={quota} />}
            {serverLlm.telemetry && (
                <div className="ai-telemetry-line">
                    Telemetry: {serverLlm.telemetry.requests} reqs ·{' '}
                    {serverLlm.telemetry.fastRequests} fast · {serverLlm.telemetry.fallbacks}{' '}
                    fallbacks · {serverLlm.telemetry.errors} errs
                </div>
            )}
            {props.showAdvancedAi && <AdvancedAiFields {...props} />}
        </div>
    );
}

/** The cog: connection, panels on this screen, open on another screen, token, AI and plugins. */
export function GlobalSettingsModal(props: GlobalSettingsModalProps) {
    return (
        <div className="settings-backdrop" onClick={props.onClose}>
            <section className="settings-modal" onClick={e => e.stopPropagation()}>
                <div className="modal-header">
                    <h2>Settings</h2>
                    <button
                        type="button"
                        className="tool-btn icon-only"
                        aria-label="Close settings"
                        onClick={props.onClose}
                    >
                        <IconClose />
                    </button>
                </div>

                <StatusSummary {...props} />
                <PanelToggles {...props} />
                <ShareSection {...props} />

                {props.connStatus === 'unauthorized' && (
                    <div className="settings-section">
                        <div className="sec-kicker">
                            <span>Server Access Token</span>
                        </div>
                        <input
                            className="fm-input"
                            type="password"
                            value={props.pairingToken}
                            onChange={e => props.onChangePairingToken(e.currentTarget.value.trim())}
                            placeholder="Enter server token"
                        />
                    </div>
                )}

                <AiSection {...props} />
                <PluginsSection api={props.plugins} />
            </section>
        </div>
    );
}
