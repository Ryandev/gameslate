import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { settingsForKind } from '../ai/ai-settings.js';
import { ChatOffContext } from '../chat/chatOff.js';
import { emptyUsage } from '../ai/llm-usage.js';
import { render } from '../testing/render.js';
import { AiSection } from './AiSection.js';
import { ChatPanel } from './ChatPanel.js';

const WHY = 'The AI chat is off in this test.';

const chatProps = {
    titleStrip: null,
    openPanelOptions: null,
    setOpenPanelOptions: vi.fn(),
    gameTitle: 'A Game',
    locationTitle: 'The Old Mill',
    options: { hintTier: 2 as const, drawMapTrails: true },
    onChangeOptions: vi.fn(),
    turns: [],
    onClearChat: vi.fn(),
    streaming: false,
    draft: '',
    onChangeDraft: vi.fn(),
    chatLogRef: createRef<HTMLDivElement>(),
    composerInputRef: createRef<HTMLInputElement>(),
    activeTrail: null,
    mapEnabled: true,
    onShowMap: vi.fn(),
    onSetWaypoint: vi.fn(),
    onClearTrail: vi.fn(),
    contextualPrompts: [{ id: 'c', label: 'Where is the exit?', prompt: 'Where is the exit?' }],
    askCompanion: vi.fn(),
    aiReady: true,
    aiNeedsLimit: false,
    onOpenSettings: vi.fn(),
};

describe('the AI chat in the demo page', () => {
    /* the demo has no key, so the real page's aiReady is false: the setup links must not show then either */
    it.each([true, false])(
        'DEMO-06: the chat says it is off (aiReady %s), with no question box, no suggested question and no setup links',
        aiReady => {
            const r = render(
                <ChatOffContext.Provider value={WHY}>
                    <ChatPanel {...chatProps} aiReady={aiReady} />
                </ChatOffContext.Provider>,
            );
            expect(r.container.querySelector('[data-testid=chat-off]')?.textContent).toBe(WHY);
            expect(r.container.querySelector('.composer-input')).toBeNull();
            expect(r.container.querySelector('.prompt-row button')).toBeNull();
            expect(r.container.querySelector('.no-ai-options')).toBeNull();
        },
    );

    it('DEMO-06: Settings -> Chat AI is a note too: no key field to paste into', () => {
        const r = render(
            <ChatOffContext.Provider value={WHY}>
                <AiSection
                    llmSettings={settingsForKind('anthropic', 'gamingpc.local')}
                    onChangeLlmSettings={() => undefined}
                    chatOptions={{ hintTier: 2, drawMapTrails: true }}
                    onChangeChatOptions={() => undefined}
                    aiUsage={emptyUsage(new Date())}
                    onReplyUsage={() => undefined}
                    pageHost="gamingpc.local"
                    isGameRunning={false}
                    onStartChat={() => undefined}
                    chatTabHidden={false}
                />
            </ChatOffContext.Provider>,
        );
        expect(r.container.querySelector('[data-testid=chat-off]')?.textContent).toBe(WHY);
        expect(r.container.querySelector('input')).toBeNull();
    });

    it('DEMO-06: without the demo the chat is as it was', () => {
        const r = render(<ChatPanel {...chatProps} />);
        expect(r.container.querySelector('.composer-input')).not.toBeNull();
        expect(r.container.querySelector('[data-testid=chat-off]')).toBeNull();
    });
});
