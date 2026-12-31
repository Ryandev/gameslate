import type { ReactNode } from 'react';
import type { AppModel } from '../hooks/useAppModel.js';
import { useSettingsPlugins, type PairingApi } from '../hooks/usePairing.js';
import { spoilerSettingsOf } from '../spoilers/SpoilerSlots.js';
import { SettingsPage, shellSettingsProps } from './SettingsPage.js';

/** Settings, over the pairing the shell holds (PAIRING-59) and the plugins it reads for it. */
export function SettingsSlot(props: {
    m: AppModel;
    titleStrip: ReactNode;
    pairing: PairingApi;
    onStartChat: () => void;
}) {
    const { m, titleStrip, pairing } = props;
    const { prefs, live, gameId, stayAwakeOn, stayAwakeHeld, toggleStayAwake, manifest, pack } = m;
    const plugins = useSettingsPlugins(pairing);
    return (
        <SettingsPage
            pairing={pairing}
            plugins={plugins}
            onStartChat={props.onStartChat}
            chatTabHidden={prefs.hiddenTabs.includes('chat')}
            tabs={{
                offered: m.nav.offeredPanels,
                rules: prefs.tabRules,
                onToggle: prefs.toggleTab,
            }}
            titleStrip={titleStrip}
            connStatus={live.connStatus}
            isGameRunning={live.isGameRunning}
            gameId={gameId}
            gameTitle={manifest?.title ?? pack?.title}
            connectedClients={live.connectedClients}
            stayAwakeOn={stayAwakeOn}
            stayAwakeHeld={stayAwakeHeld}
            onToggleStayAwake={toggleStayAwake}
            llmSettings={prefs.llmSettings}
            onChangeLlmSettings={prefs.setLlmSettings}
            aiUsage={prefs.aiUsage}
            onReplyUsage={prefs.addAiUsage}
            chatOptions={prefs.chatOptions}
            onChangeChatOptions={prefs.setChatOptions}
            spoilers={spoilerSettingsOf(m)}
            {...shellSettingsProps(m)}
        />
    );
}
