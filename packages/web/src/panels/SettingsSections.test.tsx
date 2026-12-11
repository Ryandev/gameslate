import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { AiSection } from './SettingsSections.js';

/* Settings' Chat AI section: which AI the chat uses, and the server account's quota. */

type Props = Parameters<typeof AiSection>[0];

function aiSection(over: {
    apiKey?: string;
    provider?: string;
    fastMode?: boolean;
    server?: Partial<Props['serverLlm']>;
}) {
    const props = {
        llmSettings: {
            provider: over.provider ?? 'anthropic',
            model: 'm',
            apiKey: over.apiKey ?? '',
        },
        chatOptions: { fastMode: over.fastMode ?? false },
        serverLlm: { available: false, ...over.server },
        showAdvancedAi: false,
        onToggleAdvancedAi: () => undefined,
        onChangeChatOptions: () => undefined,
        onChangeLlmSettings: () => undefined,
    } as unknown as Props;
    return render(<AiSection {...props} />);
}

const status = (r: ReturnType<typeof aiSection>) =>
    r.container.querySelector('.ai-status-line strong')?.textContent;

describe('the Chat AI section', () => {
    it.each([
        [
            'a browser key, Anthropic, fast',
            { apiKey: 'k', fastMode: true },
            'Browser key (Haiku 4.5)',
        ],
        [
            'a browser key, another provider: fast is Anthropic only',
            { apiKey: 'k', provider: 'gemini', fastMode: true },
            'Browser key (gemini)',
        ],
        [
            'the server account',
            { server: { available: true, account: 'Max' } },
            'Claude Sonnet 5.5 (Max)',
        ],
        [
            'the server account, fast, unnamed',
            { fastMode: true, server: { available: true } },
            'Claude Haiku 4.5 (server)',
        ],
        [
            'a browser key wins over the server',
            { apiKey: 'k', server: { available: true } },
            'Browser key (anthropic)',
        ],
        ['neither', {}, 'Offline hints only'],
    ] as const)('names the AI: %s', (_name, over, label) => {
        expect(status(aiSection(over))).toBe(label);
    });

    /* SETTINGS-11 */
    it.each([
        [
            'healthy, with use',
            { status: 'allowed', utilization5h: 0.42, utilization7d: 0.1 },
            'Quota healthy · 5h: 42% · 7d: 10%',
            null,
        ],
        [
            'near the limit',
            { status: 'warning', utilization5h: 0.9 },
            'Nearing the limit · 5h: 90%',
            'is-warn',
        ],
        [
            'limited',
            {
                status: 'rate_limited',
                limitingWindow: '7-day',
                blockedUntil: Date.now() + 3_600_000,
            },
            'Limit reached (7-day)',
            'is-limited',
        ],
    ] as const)('shows the quota: %s', (_name, quota, says, tone) => {
        const box = aiSection({ server: { available: true, quota } }).container.querySelector(
            '.ai-quota-box',
        );
        for (const part of says.split(' · ')) expect(box?.textContent).toContain(part);
        const tones = ['is-warn', 'is-limited'].filter(c => box?.classList.contains(c));
        expect(tones).toEqual(tone ? [tone] : []);
    });

    it.each([
        ['an unknown quota', { server: { available: true, quota: { status: 'unknown' } } }],
        [
            'a browser key in use',
            { apiKey: 'k', server: { available: true, quota: { status: 'allowed' } } },
        ],
        ['no server account', { server: { available: false, quota: { status: 'allowed' } } }],
    ] as const)('no quota box with %s', (_name, over) => {
        expect(aiSection(over).container.querySelector('.ai-quota-box')).toBeNull();
    });
});
