import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QUIET_MS } from '../hooks/useQuietAfter.js';
import { prompt } from '../testing/consent.js';
import { render } from '../testing/render.js';
import { ReadQuestion } from './ReadQuestion.js';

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

    it('FIRSTRUN-16: takes no answer for 600 ms, then each button answers with the prompt id', () => {
        const answer = vi.fn(() => Promise.resolve());
        start(<ReadQuestion prompt={prompt({ promptId: 'p9' })} onAnswer={answer} />);
        act(() => button('Allow')?.click());
        expect(answer).not.toHaveBeenCalled();
        pastQuiet();
        act(() => button('Not now')?.click());
        expect(answer).toHaveBeenCalledWith('p9', 'not-now');
        act(() => button('Never')?.click());
        expect(answer).toHaveBeenCalledWith('p9', 'never');
        act(() => button('Allow')?.click());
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
});
