import { act } from 'react';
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
    aiReady: true,
    aiNeedsLimit: false,
    onOpenSettings: vi.fn(),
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

describe('a model too busy to answer', () => {
    it('SETTINGS-840: its card sits in the feed, under the question', () => {
        const r = render(
            <ChatPanel
                {...props}
                turns={[{ role: 'user', content: 'Where now?' }]}
                busyCard={<p id="busy">busy</p>}
            />,
        );
        const feed = r.container.querySelector('.chat-feed');
        expect(feed?.lastElementChild?.id).toBe('busy');
        /* SETTINGS-838: it can take the focus when the card goes */
        expect(feed?.getAttribute('tabindex')).toBe('-1');
    });
});

describe('Chat with no AI set up', () => {
    it("CHAT-05: the note takes the question box's place; the suggested questions stay", () => {
        const chip = { id: 'c', label: 'Where is the exit?', prompt: 'Where is the exit?' };
        const r = render(<ChatPanel {...props} aiReady={false} contextualPrompts={[chip]} />);
        expect(r.container.querySelector('.composer-input')).toBeNull();
        expect(r.container.querySelector('.chat-footer .no-ai-note')?.textContent).toContain(
            'No AI set up yet. Free ways to try it:',
        );
        expect(r.button('Where is the exit?')).toBeDefined();
        r.click(r.button('Set one up in Settings → Chat AI'));
        expect(props.onOpenSettings).toHaveBeenCalled();
    });
});

describe('a suggested question', () => {
    /* CHAT-10: exactly these args, so no `asked: 'typed'`: the chip is asked as a suggestion */
    it('CHAT-10: tapping a chip asks its prompt at its tier, about its pin, as a suggestion', () => {
        const askCompanion = vi.fn();
        const landmark = {
            id: 'mill',
            label: 'Mill',
            kind: 'poi' as const,
            world: [0, 0, 0] as [number, number, number],
        };
        const chip = {
            id: 'c',
            label: 'Get to the mill',
            prompt: 'How do I reach the Mill?',
            tierOverride: 3 as const,
            landmark,
        };
        const r = render(
            <ChatPanel {...props} askCompanion={askCompanion} contextualPrompts={[chip]} />,
        );
        r.click(r.button('Get to the mill'));
        expect(askCompanion).toHaveBeenCalledWith('How do I reach the Mill?', {
            tier: 3,
            landmark,
        });
    });
});

describe('a long suggested question', () => {
    it('CHAT-12: carries its whole text as its title and name, drawn in a box that clips', () => {
        const label = 'Get to the old mill past the Kokiri Forest training grounds';
        const chip = { id: 'c', label, prompt: 'How do I reach the Mill?' };
        const r = render(<ChatPanel {...props} contextualPrompts={[chip]} />);
        const button = r.button(label);
        expect(button?.getAttribute('title')).toBe(label);
        expect(button?.querySelector('.pr-btn-text')?.textContent).toBe(label);
    });
});

describe('Chat with no usage limit chosen', () => {
    it('SETTINGS-36: says to set a limit, with a way to Settings, instead of the question box', () => {
        const onOpenSettings = vi.fn();
        const r = render(<ChatPanel {...props} aiNeedsLimit onOpenSettings={onOpenSettings} />);
        expect(r.container.querySelector('.composer-input')).toBeNull();
        expect(r.container.querySelector('.chat-footer .no-ai-note')?.textContent).toContain(
            'Set a usage limit in Settings → Chat AI to start chatting.',
        );
        r.click(r.button('Open Settings → Chat AI'));
        /* the page it promises, named from the closed list (SETTINGS-158) */
        expect(onOpenSettings).toHaveBeenCalledExactlyOnceWith('ai');
    });
});

type Props = Parameters<typeof ChatPanel>[0];
const chat = (over: Partial<Record<keyof Props, unknown>>) => {
    const p = { ...props, ...over } as unknown as Props;
    return { r: render(<ChatPanel {...p} />), p };
};

const waypoint = {
    kind: 'waypoint' as const,
    id: 'w',
    label: 'Route to the mill',
    targetName: 'The Mill',
    landmarkId: 'mill',
    world: [0, 0, 0] as [number, number, number],
    layerId: 'f1',
};
const followup = {
    kind: 'followup' as const,
    id: 'f',
    label: 'Tell me more',
    prompt: 'more',
    tierOverride: 3 as const,
};
const reply = { role: 'assistant' as const, content: 'Go north.', actions: [waypoint, followup] };
const trailTo = (landmarkId: string) => ({ trail: { waypoints: [{ landmarkId }] } });

describe("Chat's options", () => {
    it('CHAT-40: Hint style says which choice is on, by role and state', () => {
        const view = chat({ openPanelOptions: 'chat' }).r;
        const radios = [...view.container.querySelectorAll('[role="radio"]')];
        expect(radios.map(radio => radio.textContent)).toEqual(['Subtle', 'Guided', 'Direct']);
        const checked = radios.filter(radio => radio.getAttribute('aria-checked') === 'true');
        expect(checked.map(radio => radio.textContent)).toEqual(['Guided']);
        expect(radios.map(radio => radio.getAttribute('aria-checked'))).toEqual([
            'false',
            'true',
            'false',
        ]);
    });

    it('each switch flips its own option and keeps the others', () => {
        const onChangeOptions = vi.fn();
        const { r } = chat({ openPanelOptions: 'chat', onChangeOptions });
        r.click(r.button('Draw AI routes onto Map'));
        expect(onChangeOptions).toHaveBeenLastCalledWith({ hintTier: 2, drawMapTrails: false });
        r.click(r.button('Fast responses (Haiku 5.5)'));
        expect(onChangeOptions).toHaveBeenLastCalledWith({
            hintTier: 2,
            drawMapTrails: true,
            fastMode: true,
        });
    });

    it.each([
        ['an empty chat has nothing to clear', [], false],
        ['a chat with turns offers to clear it, for this game', [reply], true],
    ] as const)('%s', (_name, turns, offered) => {
        const onClearChat = vi.fn();
        const setOpenPanelOptions = vi.fn();
        const { r } = chat({ openPanelOptions: 'chat', turns, onClearChat, setOpenPanelOptions });
        const clear = r.button('Clear chat for A Hand-made Game');
        expect(clear !== undefined).toBe(offered);
        if (!clear) return;
        r.click(clear);
        expect(onClearChat).toHaveBeenCalledOnce();
        expect(setOpenPanelOptions).toHaveBeenCalledWith(null);
    });
});

describe("a reply's buttons", () => {
    it.each([
        [
            "no route yet: the reply's own words",
            null,
            true,
            { label: 'Route to the mill', clear: false },
        ],
        [
            'its route is on, with a map: view it',
            trailTo('mill'),
            true,
            { label: 'View waypoint: The Mill', clear: true },
        ],
        [
            'its route is on, no map: say it is set',
            trailTo('mill'),
            false,
            { label: 'Waypoint set: The Mill', clear: true },
        ],
        [
            "another reply's route is on",
            trailTo('gate'),
            true,
            { label: 'Route to the mill', clear: false },
        ],
    ] as const)('waypoint: %s', (_name, activeTrail, mapEnabled, shows) => {
        const { r } = chat({ turns: [reply], activeTrail, mapEnabled });
        expect(r.button(shows.label)).toBeDefined();
        expect(r.button('Clear waypoint') !== undefined).toBe(shows.clear);
    });

    /* SPOILERS-73: a pin the level holds back is never "Waypoint set: ?" */
    it.each([
        [true, 'View waypoint'],
        [false, 'Waypoint set'],
    ] as const)(
        'SPOILERS-73: a held pin, map %s: "%s" with no name or "?"',
        (mapEnabled, label) => {
            const held = { ...waypoint, label: 'Set waypoint', targetName: '?' };
            const heldReply = { ...reply, actions: [held] };
            const { r } = chat({ turns: [heldReply], activeTrail: trailTo('mill'), mapEnabled });
            expect(r.button(label)).toBeDefined();
            expect(r.container.textContent).not.toContain('waypoint: ?');
            expect(r.container.textContent).not.toContain('set: ?');
        },
    );

    /* CHAT-10: exactly these args, so no `asked: 'typed'`: a follow-up is Mabel's wording */
    it('CHAT-10: a follow-up asks its own prompt at its own tier, and waits while a reply streams', () => {
        const askCompanion = vi.fn();
        const idle = chat({ turns: [reply], askCompanion }).r;
        idle.click(idle.button('Tell me more'));
        expect(askCompanion).toHaveBeenCalledWith('more', { tier: 3 });
        expect(chat({ turns: [reply], streaming: true }).r.button('Tell me more')?.disabled).toBe(
            true,
        );
    });
});

describe('the question box', () => {
    it.each([
        ['sends the trimmed question and empties the box', '  where now? ', false, 'where now?'],
        ['sends nothing blank', '   ', false, null],
        ['sends nothing while a reply streams', 'where now?', true, null],
    ] as const)('%s', (_name, draft, streaming, asked) => {
        const askCompanion = vi.fn();
        const onChangeDraft = vi.fn();
        const { r } = chat({ draft, streaming, askCompanion, onChangeDraft });
        const form = r.container.querySelector('form');
        if (!form) throw new Error('no question box form');
        act(() => {
            form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        });
        if (asked) {
            /* CHAT-10: the player's own words go as written */
            expect(askCompanion).toHaveBeenCalledWith(asked, { asked: 'typed' });
            expect(onChangeDraft).toHaveBeenCalledWith('');
        } else {
            expect(askCompanion).not.toHaveBeenCalled();
            expect(onChangeDraft).not.toHaveBeenCalled();
        }
    });
});
