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
 * `AIza…` and, since May 2026, `AQ.…`, xAI `xai-…`, Groq `gsk_…`, Hugging Face `hf_…`), GitHub's and
 * npm's (tools/secret-patterns.ere, which a test holds this to), and a private key's heading, PGP's
 * among them, with what follows it */
const ISSUED = [
    'sk-[A-Za-z0-9_-]{16,}',
    'AIza[0-9A-Za-z_-]{30,}',
    'AQ\\.[A-Za-z0-9_-]{20,}',
    'xai-[A-Za-z0-9_-]{20,}',
    'gsk_[A-Za-z0-9]{20,}',
    'hf_[A-Za-z0-9]{20,}',
    'gh[pousr]_[A-Za-z0-9]{30,}',
    'github_pat_[A-Za-z0-9_]{30,}',
    'npm_[A-Za-z0-9]{30,}',
].join('|');
/* not inside a word ("risk-…"); an underscore before one is no word ("my_sk-…"). No lookbehind: an
 * older Safari can't read one (BROWSER-10) */
const ALONE = `(?:\\b|_)(?:${ISSUED})`;
const PRIVATE_KEY = '-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[^-]*';
/* in a note, "Bearer of the Curse" is words: only a token's length counts */
const BEARER = '[Bb][Ee][Aa][Rr][Ee][Rr]\\s+';
const LONG_TOKEN = '[A-Za-z0-9._~+/=-]{16,}';
/* any token after the header's own "Bearer" that a server echoes back, however short */
const KEY_SHAPES = new RegExp(
    `(${ALONE}|${PRIVATE_KEY})|(Bearer\\s+(?=\\S)|${BEARER}(?=${LONG_TOKEN}))\\S+`,
    'g',
);
const HELD_SHAPES = new RegExp(`${ALONE}|${PRIVATE_KEY}|${BEARER}${LONG_TOKEN}`);
export const HIDDEN = '[key hidden]';

/** The text with anything shaped like a key taken out (SETTINGS-28). */
export const hideKeyShapes = (text: string): string =>
    text.replace(KEY_SHAPES, (_m, shaped: string | undefined, bearer?: string) =>
        shaped ? HIDDEN : `${bearer ?? ''}${HIDDEN}`,
    );

/** Whether the text holds anything shaped like a key (CHAT-30). */
export const holdsKeyShape = (text: string): boolean => HELD_SHAPES.test(text);
