import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QUIET_MS } from '../hooks/useQuietAfter.js';
import { prompt } from '../testing/consent.js';
import { render } from '../testing/render.js';
import { ReadQuestion } from './ReadQuestion.js';

const press = (click: () => void) =>
    act(async () => {
        click();
        await Promise.resolve();
    });

/* the read question as a pop-up (FIRSTRUN-16) */

afterEach(() => {
    vi.useRealTimers();
});
const dialog = () => document.body.querySelector('[role="dialog"]');
const button = (name: string) =>
    [...document.body.querySelectorAll('button')].find(x => x.textContent === name);
const start = (ui: React.ReactElement) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const r = render(ui);
    return r;
};
const pastQuiet = () =>
    act(() => {
        vi.advanceTimersByTime(QUIET_MS + 1);
    });

describe('FIRSTRUN-16: the read question pop-up', () => {
    it('FIRSTRUN-16: a dialog over the page, in the core’s words, with Allow, Not now and Never', () => {
        start(<ReadQuestion prompt={prompt()} onAnswer={() => Promise.resolve()} />);
        const d = dialog();
        expect(d?.getAttribute('aria-modal')).toBe('true');
        expect(d?.textContent).toContain("Read Majora's Mask?");
        expect(d?.textContent).toContain('Program: 2s2h.elf');
        expect(['Allow', 'Not now', 'Never'].map(n => button(n) !== undefined)).toEqual([
            true,
            true,
            true,
        ]);
    });

    it('FIRSTRUN-16: the question is the pop-up’s heading, as the build question’s is, not the small caps line of the card in Settings', () => {
        start(<ReadQuestion prompt={prompt()} onAnswer={() => Promise.resolve()} />);
        expect(dialog()?.querySelector('h2')?.textContent).toBe("Read Majora's Mask?");
        expect(dialog()?.querySelector('.sec-kicker')).toBeNull();
    });

    it('FIRSTRUN-16: takes no answer for 600 ms, then each button answers with the prompt id', async () => {
        const answer = vi.fn(() => Promise.resolve());
        start(<ReadQuestion prompt={prompt({ promptId: 'p9' })} onAnswer={answer} />);
        act(() => button('Allow')?.click());
        expect(answer).not.toHaveBeenCalled();
        pastQuiet();
        await press(() => button('Not now')?.click());
        expect(answer).toHaveBeenCalledWith('p9', 'not-now');
        await press(() => button('Never')?.click());
        expect(answer).toHaveBeenCalledWith('p9', 'never');
        await press(() => button('Allow')?.click());
        expect(answer).toHaveBeenLastCalledWith('p9', 'allow');
    });

    it('FIRSTRUN-16: a refused answer says why in the pop-up and the question stays', async () => {
        start(
            <ReadQuestion prompt={prompt()} onAnswer={() => Promise.reject(new Error('gone'))} />,
        );
        pastQuiet();
        await act(async () => {
            button('Allow')?.click();
            await Promise.resolve();
        });
        expect(dialog()?.textContent).toContain('gone');
        expect(button('Allow')).toBeDefined();
    });

    it('FIRSTRUN-16: another question is new buttons, quiet again', () => {
        const ui = (id: string) => (
            <ReadQuestion prompt={prompt({ promptId: id })} onAnswer={() => Promise.resolve()} />
        );
        const r = start(ui('a'));
        pastQuiet();
        expect(button('Allow')?.disabled).toBe(false);
        r.rerender(ui('b'));
        expect(button('Allow')?.disabled).toBe(true);
    });

    it('FIRSTRUN-16: the same id with other things shown (a new line, a warning, another build) is a new question: quiet again', () => {
        const ui = (over: Parameters<typeof prompt>[0]) => (
            <ReadQuestion prompt={prompt(over)} onAnswer={() => Promise.resolve()} />
        );
        const r = start(ui({}));
        pastQuiet();
        expect(button('Allow')?.disabled).toBe(false);
        r.rerender(ui({ build: { id: 'b2', name: '2.0.0', matchedBy: 'build-id' } }));
        expect(button('Allow')?.disabled).toBe(true);
        pastQuiet();
        r.rerender(ui({ build: { id: 'b2', name: '2.0.0', matchedBy: 'build-id' }, file: '~/x' }));
        expect(button('Allow')?.disabled).toBe(true);
        pastQuiet();
        r.rerender(
            ui({
                build: { id: 'b2', name: '2.0.0', matchedBy: 'build-id' },
                file: '~/x',
                warnings: [{ kind: 'found-running' }],
            }),
        );
        expect(button('Allow')?.disabled).toBe(true);
    });

    it('FIRSTRUN-16: an answer that keeps failing can be put away with Close; no Close before a failure', async () => {
        const away = vi.fn();
        start(
            <ReadQuestion
                prompt={prompt()}
                onAnswer={() => Promise.reject(new Error('PC not reachable'))}
                onClose={away}
            />,
        );
        pastQuiet();
        expect(button('Close')).toBeUndefined();
        await act(async () => {
            button('Allow')?.click();
            await Promise.resolve();
        });
        expect(dialog()?.textContent).toContain('PC not reachable');
        act(() => button('Close')?.click());
        expect(away).toHaveBeenCalledTimes(1);
    });
});

describe('FIRSTRUN-16: while an answer is being sent', () => {
    it('FIRSTRUN-16: the buttons are off, so one press is one answer, and back on if it is refused', async () => {
        let refuse: (e: Error) => void = () => {};
        const answer = vi.fn(() => new Promise<void>((_ok, no) => (refuse = no)));
        start(<ReadQuestion prompt={prompt()} onAnswer={answer} />);
        pastQuiet();
        act(() => button('Allow')?.click());
        expect(button('Allow')?.disabled).toBe(true);
        expect(button('Never')?.disabled).toBe(true);
        act(() => button('Never')?.click());
        expect(answer).toHaveBeenCalledTimes(1);
        await act(async () => {
            refuse(new Error('no'));
            await Promise.resolve();
        });
        expect(button('Allow')?.disabled).toBe(false);
    });
});

describe('FIRSTRUN-16: the pop-up holds the focus and the page', () => {
    it('FIRSTRUN-16: the focus moves into the dialog, and the rest of the page is inert until it goes', () => {
        const page = document.createElement('main');
        document.body.append(page);
        const r = start(<ReadQuestion prompt={prompt()} onAnswer={() => Promise.resolve()} />);
        expect(document.activeElement).toBe(dialog());
        expect(page.hasAttribute('inert')).toBe(true);
        r.unmount();
        expect(page.hasAttribute('inert')).toBe(false);
        page.remove();
    });

    it('FIRSTRUN-16: Tab goes round the dialog’s own buttons, from the last to the first and back', () => {
        start(<ReadQuestion prompt={prompt()} onAnswer={() => Promise.resolve()} />);
        pastQuiet();
        const tab = (shiftKey: boolean) =>
            act(() => {
                dialog()?.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true }),
                );
            });
        button('Never')?.focus();
        tab(false);
        expect(document.activeElement).toBe(button('Allow'));
        tab(true);
        expect(document.activeElement).toBe(button('Never'));
    });
});
