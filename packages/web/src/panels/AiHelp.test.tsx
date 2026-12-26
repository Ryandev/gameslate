import { describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { NoAiNote } from './AiHelp.js';

describe('the "No AI set up yet" note', () => {
    it('CHAT-05: names three free ways to try, says it is not sponsored, and links How to choose', () => {
        const r = render(<NoAiNote />);
        expect(r.container.querySelector('.no-ai-title')?.textContent).toBe(
            'No AI set up yet. Free ways to try it:',
        );
        expect(
            [...r.container.querySelectorAll('.no-ai-options li')].map(li => li.textContent),
        ).toEqual([
            'Google Gemini (free tier with a Google account)',
            'OpenRouter (free models, limited per day)',
            'Ollama / LM Studio (runs on your own computer, no account)',
        ]);
        expect(r.text()).toContain('Not sponsored: GameSlate gets nothing from these links.');
        expect(r.button('How to choose')).toBeDefined();
    });

    it("CHAT-06: each option opens that type's setup page, with what's free and its source", () => {
        const r = render(<NoAiNote />);
        r.click(r.button('OpenRouter'));
        const sheet = r.container.querySelector('.ai-help-sheet');
        expect(sheet?.getAttribute('aria-label')).toBe('OpenRouter');
        expect(sheet?.querySelector('.ai-help-free')?.textContent).toMatch(
            /^What's free \(as of December 2026\): .*1,000 a day.* Check the provider's page: https:\/\/openrouter\.ai\/docs\/api\/reference\/limits$/,
        );
        r.click(
            r.container.querySelector<HTMLButtonElement>('.ai-help-sheet [aria-label="Close"]') ??
                undefined,
        );
        expect(r.container.querySelector('.ai-help-sheet')).toBeNull();
        r.click(r.button('How to choose'));
        expect(r.container.querySelector('.ai-help-sheet')?.getAttribute('aria-label')).toBe(
            'How to choose',
        );
    });

    it('CHAT-05: in Chat it points to Settings → Chat AI', () => {
        const onOpenSettings = vi.fn();
        const r = render(<NoAiNote onOpenSettings={onOpenSettings} />);
        r.click(r.button('Set one up in Settings → Chat AI'));
        expect(onOpenSettings).toHaveBeenCalledExactlyOnceWith('ai'); /* SETTINGS-158 */
        expect(render(<NoAiNote />).button('Set one up in Settings → Chat AI')).toBeUndefined();
    });
});
