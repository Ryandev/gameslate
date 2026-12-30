import { limitExempt, type LlmSettings } from './ai-settings.js';
import type { TokenUsage } from './ai-protocols.js';
import type { ReplyEnd } from './llm-usage.js';

/*
 * What one question counts toward the device's limits (SETTINGS-11), for Chat and the test question
 * alike: the usage the provider reported, else an estimate from the text, and nothing at all for a
 * question it refused or that never left.
 */

/** A reply's reported usage (null when the provider gave none) and how it ended. */
export type OnReplyUsage = (usage: Partial<TokenUsage> | null, end: ReplyEnd) => void;

/* About four characters a token in English text: a stated estimate for a reply whose AI
 * reported no size, so a limit still counts it. */
const CHARS_PER_TOKEN = 4;
const textTokens = (texts: readonly string[]): number =>
    Math.ceil(texts.reduce((n, t) => n + t.length, 0) / CHARS_PER_TOKEN);

/** Follows one question; `sent` is every text that goes out with it. */
export function replyCount(settings: LlmSettings, sent: readonly string[], count: OnReplyUsage) {
    let usage: Partial<TokenUsage> | null = null;
    let mayCharge = false;
    let text = '';
    return {
        onMayCharge: (may: boolean) => {
            mayCharge = may;
        },
        /** the usage so far; Anthropic reports it in two parts */
        onUsage: (next: Partial<TokenUsage>) => {
            usage = { ...usage, ...next };
        },
        onText: (delta: string) => {
            text += delta;
        },
        text: () => text,
        /** counts it, however it ended: one cut short was still paid for */
        end: (completed: boolean): void => {
            if (mayCharge)
                count(usage, {
                    completed,
                    ...(limitExempt(settings)
                        ? {}
                        : { estimatedTokens: textTokens([...sent, text]) }),
                });
        },
    };
}
