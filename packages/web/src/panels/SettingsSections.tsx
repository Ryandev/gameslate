/* The sections of Settings (SettingsPage.tsx lays them out as cards). */
import type { ReactNode } from 'react';
import type { ChatOptions } from '../settings/appConfig.js';
import { IconQr } from '../icons.js';
import type { LlmSettings } from '../ai/ai-settings.js';
import type { UsageRecord } from '../ai/llm-usage.js';
import { DiscLine, type DiscRead } from './DiscLine.js';
import type { PairingApi } from '../hooks/usePairing.js';
import type { ProblemFocus } from '../problem-focus.js';
import type { PluginFocus } from '../hooks/useShellState.js';
import type { ConsentAnswer, ConsentState } from '../session/consent-messages.js';
import { PairingSection } from './PairingSection.js';
import {
    AddressFallback,
    AuthorityFingerprint,
    CopyLinkButton,
    SecurityNote,
} from './ShareSheet.js';
import { authorityOf, NetworkSwitch, type NetworkRead } from './NetworkSwitch.js';
import type { PluginsApi } from '../hooks/usePlugins.js';
import type { SpoilerSettings } from './SpoilerSection.js';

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
    chatOptions: ChatOptions;
    onChangeChatOptions: (next: ChatOptions) => void;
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

/** Share with another device: the network switch, then, while other devices may connect, the
 * QR code and the link (NETWORK-09, 10). */
export function ShareSection(props: {
    onShowQr: () => void;
    disc: DiscRead;
    network: NetworkRead;
    setNetwork: (lan: boolean) => void;
    /** the link another device opens (`shareLink`), or null while none can */
    link: string | null;
    /** the same by the PC's address (`shareAddressLink`) */
    addressLink: string | null;
    /** who this page is to the PC, and on the PC its devices (PAIRING-11..18) */
    pairing: PairingApi;
}) {
    const { link } = props;
    return (
        <div className="settings-section share-section">
            <DiscLine disc={props.disc} show="problems" />
            <NetworkSwitch network={props.network} set={props.setNetwork} />
            {link !== null && (
                <>
                    <p className="qr-help">
                        Open GameSlate on a phone or tablet by scanning a code.
                    </p>
                    <div className="qr-actions-row">
                        <button type="button" className="tool-btn" onClick={props.onShowQr}>
                            <IconQr />
                            <span>Show QR code</span>
                        </button>
                        <CopyLinkButton url={link} />
                    </div>
                    <AddressFallback link={props.addressLink} />
                    <PairingSection api={props.pairing} />
                    <SecurityNote />
                </>
            )}
        </div>
    );
}

/** Devices' last section, closed until opened (SETTINGS-602): the status line, the disc the PC
 * found, and GameSlate's certificate, which shows only where the links do. */
export function ConnectionDetails(props: {
    page: SettingsPageProps;
    disc: DiscRead;
    network: NetworkRead;
    /** the link another device opens, or null while none can */
    link: string | null;
}) {
    return (
        <details className="connection-details">
            <summary>Connection details</summary>
            <StatusSummary {...props.page} />
            <DiscLine disc={props.disc} show="read" live={props.page.connStatus === 'live'} />
            {props.link !== null && (
                <AuthorityFingerprint authority={authorityOf(props.network.view)} />
            )}
        </details>
    );
}

export const STAY_AWAKE_REFUSED =
    "The browser isn't letting this screen stay awake. Tap anywhere to try again.";

export { AiSection } from './AiSection.js';
