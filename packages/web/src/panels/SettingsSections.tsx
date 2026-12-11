/* The sections of Settings (SettingsPage.tsx lays them out as cards). */
import type { ReactNode } from 'react';
import type { ServerLlmStatus } from '@gameslate/sdk';
import type { ChatOptions } from '../appConfig.js';
import { IconQr } from '../icons.js';
import type { LlmProviderId, LlmSettings } from '../llm.js';
import { formatQuotaWait } from '../llm-stream.js';
import { CopyLinkButton } from './ShareSheet.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import { OptionToggle } from './PanelChrome.js';

export type ConnStatus = 'connecting' | 'live' | 'offline' | 'unauthorized';

export interface SettingsPageProps {
    /** the page's title strip, first in its scrolling column (SHELL-08); null in a test */
    titleStrip: ReactNode;
    connStatus: ConnStatus;
    isGameRunning: boolean;
    gameId: string | null;
    gameTitle: string | undefined;
    connectedClients: number;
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
    plugins: PluginsApi;
}

const PROVIDER_DEFAULT_MODELS: Record<LlmProviderId, string> = {
    anthropic: 'claude-sonnet-5-5',
    gemini: 'gemini-2.5-flash',
    openrouter: 'google/gemini-2.5-flash',
};

function isProvider(v: string): v is LlmProviderId {
    return v in PROVIDER_DEFAULT_MODELS;
}

function statusLabel(p: SettingsPageProps): string {
    if (p.connStatus === 'unauthorized') return 'Access token required';
    if (p.connStatus !== 'live') return 'Offline · Reconnecting';
    if (p.isGameRunning) return `Live · ${p.gameTitle ?? p.gameId}`;
    if (p.gameId) return `Idle · Last played ${p.gameTitle ?? p.gameId}`;
    return 'Connected · Waiting for game';
}

export function StatusSummary(props: SettingsPageProps) {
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

export function ShareSection(props: { onShowQr: () => void }) {
    return (
        <div className="settings-section">
            <p className="qr-help">Open GameSlate on a phone or tablet by scanning a code.</p>
            <div className="qr-actions-row">
                <button type="button" className="tool-btn" onClick={props.onShowQr}>
                    <IconQr />
                    <span>Show QR code</span>
                </button>
                <CopyLinkButton />
            </div>
        </div>
    );
}

/** This screen's own settings: what applies to this device only. */
export function ScreenSection(props: Pick<SettingsPageProps, 'stayAwakeOn' | 'onToggleStayAwake'>) {
    return (
        <div className="settings-section">
            <OptionToggle
                label="Keep the screen awake"
                checked={props.stayAwakeOn}
                onToggle={props.onToggleStayAwake}
            />
        </div>
    );
}

function aiLabel(p: SettingsPageProps): string {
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
                    : quota.status === 'warning'
                      ? 'Nearing the limit'
                      : 'Quota healthy'}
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

function AdvancedAiFields(props: SettingsPageProps) {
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
        </div>
    );
}

export function AiSection(props: SettingsPageProps) {
    const { serverLlm, llmSettings, chatOptions } = props;
    const quota = serverLlm.quota;
    return (
        <div className="settings-section settings-plate">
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
