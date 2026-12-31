import { settingsForKind } from '../ai/ai-settings.js';
import { emptyUsage } from '../ai/llm-usage.js';
import type { SettingsPageProps } from '../panels/SettingsPage.js';
import { pairingApi } from './pairing.js';
import { pluginsApi } from './plugins.js';

/** Settings' page props with nothing set up, for tests that put the whole page on screen. */
export function settingsProps(over: Partial<SettingsPageProps> = {}): SettingsPageProps {
    const base: SettingsPageProps = {
        titleStrip: null,
        connStatus: 'live',
        isGameRunning: false,
        gameId: null,
        gameTitle: undefined,
        connectedClients: 0,
        stayAwakeOn: false,
        stayAwakeHeld: false,
        onToggleStayAwake: () => undefined,
        llmSettings: settingsForKind('anthropic', 'pc.local'),
        onChangeLlmSettings: () => undefined,
        aiUsage: emptyUsage(new Date()),
        onReplyUsage: () => undefined,
        chatOptions: { hintTier: 1, drawMapTrails: false },
        onChangeChatOptions: () => undefined,
        onStartChat: () => undefined,
        chatTabHidden: false,
        tabs: {
            offered: ['map', 'inventory', 'missions', 'reference', 'chat'],
            rules: { hidden: [], aiSetUp: true },
            onToggle: () => undefined,
        },
        plugins: pluginsApi(),
        pairing: pairingApi(),
        spoilers: {
            gameTitle: null,
            level: 'left',
            revealed: 0,
            onLevel: () => undefined,
            onHideRevealed: () => undefined,
        },
    };
    /* the test's own props win; an absent one stays the default */
    return Object.assign(base, over);
}
