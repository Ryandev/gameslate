import type { AiKind } from './ai-settings.js';

/* the prefixes only one provider gives out (`sk-` alone is OpenAI's and many servers') */
const KEY_PREFIXES: readonly { prefix: string; kind: AiKind; says: string }[] = [
    { prefix: 'AIza', kind: 'gemini', says: 'a Google key: pick Google Gemini' },
    { prefix: 'sk-ant-', kind: 'anthropic', says: 'an Anthropic key: pick Anthropic' },
    { prefix: 'sk-or-', kind: 'openrouter', says: 'an OpenRouter key: pick OpenRouter' },
];

/** Why a key typed for one AI is plainly another's (SETTINGS-25); null when nothing says so. */
export function wrongAiForKey(kind: AiKind, key: string): string | null {
    const owner = KEY_PREFIXES.find(p => key.trim().startsWith(p.prefix));
    return owner === undefined || owner.kind === kind
        ? null
        : `This looks like ${owner.says} above.`;
}

/* key shapes the providers issue (Anthropic and OpenAI `sk-…`, OpenRouter `sk-or-…`, Google
 * `AIza…`) and any bearer token a server echoes back */
const KEY_SHAPES = /\b(sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,})|(Bearer\s+)\S+/g;
export const HIDDEN = '[key hidden]';

/** The text with anything shaped like a key taken out (SETTINGS-28). */
export const hideKeyShapes = (text: string): string =>
    text.replace(KEY_SHAPES, (_m, shaped: string | undefined, bearer?: string) =>
        shaped ? HIDDEN : `${bearer ?? ''}${HIDDEN}`,
    );
