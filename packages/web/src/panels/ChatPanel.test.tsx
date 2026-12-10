import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { ChatPanel } from './ChatPanel.js';

const props = {
    titleStrip: null,
    openPanelOptions: null,
    setOpenPanelOptions: vi.fn(),
    gameTitle: 'A Hand-made Game',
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
    contextualPrompts: [],
    askCompanion: vi.fn(),
};

describe('ChatPanel', () => {
    it('CHAT-02: names the place once, in the empty feed, not again in the input', () => {
        const r = render(<ChatPanel {...props} />);
        expect(r.text().match(/The Old Mill/g)).toHaveLength(1);
        const input = r.container.querySelector('.composer-input');
        expect(input?.getAttribute('placeholder')).toBe('Ask a question…');
        expect(r.container.innerHTML.match(/The Old Mill/g)).toHaveLength(1);
    });
});
