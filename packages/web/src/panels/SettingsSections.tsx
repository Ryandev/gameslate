/* The sections of Settings (SettingsPage.tsx lays them out as cards). */
import type { ReactNode } from 'react';
import type { ChatOptions } from '../settings/appConfig.js';
import type { LlmSettings } from '../ai/ai-settings.js';
import type { UsageRecord } from '../ai/llm-usage.js';
import type { OnReplyUsage } from '../ai/reply-count.js';
import type { PairingApi } from '../hooks/usePairing.js';
import type { ProblemFocus } from '../problem-focus.js';
import type { PluginFocus } from '../hooks/useShellState.js';
import type { ConsentAnswer, ConsentState } from '../session/consent-messages.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import type { SpoilerSettings } from './SpoilerSection.js';
import type { TabsSettings } from './TabsPage.js';
import type { StreamStatus } from '../banners/NoGameBanner.js';

export type ConnStatus = 'connecting' | 'live' | 'offline';

export interface SettingsPageProps {
    /** the page's title strip, first in its scrolling column (SHELL-08); null in a test */
    titleStrip: ReactNode;
    connStatus: ConnStatus;
    isGameRunning: boolean;
    gameId: string | null;
    gameTitle: string | undefined;
    connectedClients: number;
    stayAwakeOn: boolean;
    /** whether a lock is held right now: "on" is the player's choice, this is what the browser gave */
    stayAwakeHeld: boolean;
    onToggleStayAwake: () => void;
    llmSettings: LlmSettings;
    onChangeLlmSettings: (next: LlmSettings) => void;
    aiUsage: UsageRecord;
    /** counts the test question like any reply (SETTINGS-11) */
    onReplyUsage: OnReplyUsage;
    chatOptions: ChatOptions;
    onChangeChatOptions: (next: ChatOptions) => void;
    /** opens Chat, from Chat AI's Start chatting (SETTINGS-841) */
    onStartChat: () => void;
    /** the player hid Chat: "Start chatting" is not drawn (SETTINGS-868) */
    chatTabHidden: boolean;
    /** the Tabs page's tabs and switches (SETTINGS-862) */
    tabs: TabsSettings;
    plugins: PluginsApi;
    /** who this page is to the PC (docs/specs/pairing.md) */
    pairing: PairingApi;
    /** the game's spoiler level and reveals (SPOILERS-01, SPOILERS-14) */
    spoilers: SpoilerSettings;
    /** the problem a stopped line's Details opened Settings at (REPORTS-25), if any */
    problemFocus?: ProblemFocus | null;
    /** the PC's first-time read prompt (SETTINGS-107) and how it is answered */
    consent?: ConsentState | null;
    onAnswerConsent?: (promptId: string, answer: ConsentAnswer) => Promise<void>;
    /** the plugin whose card a pause's link opened Settings at (SETTINGS-115), if any */
    pluginFocus?: PluginFocus | null;
    /** what the shell knows of the game beyond the link, for the card at the top (SETTINGS-897) */
    now?: {
        stream: StreamStatus;
        pageStale: boolean;
        unreadNotice: string | null;
        readingStopped: boolean;
    };
    /** told whether the front page, with its card, is on screen (SETTINGS-899) */
    onFront?: (front: boolean) => void;
}

function statusLabel(p: SettingsPageProps): string {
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

/** What the row says while nothing is held (SETTINGS-363). */
export const STAY_AWAKE_REFUSED =
    "The browser isn't letting this screen stay awake. Tap anywhere to try again.";

export { AiSection } from './AiSection.js';
