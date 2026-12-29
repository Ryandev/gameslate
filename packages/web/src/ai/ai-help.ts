import type { AiKind } from './ai-settings.js';

/*
 * What the in-app setup pages say (SETTINGS-19), and the one place what's free is written down
 * (CHAT-07), so the "No AI set up yet" note and the help pages can't disagree. Every fact was read
 * on the provider's own page on 2026-12-12 and names it; links are plain, with no referral or
 * tracking parameters (CHAT-06, ai-help.test.ts). Re-check them when a provider changes its offer.
 */

export const FREE_AS_OF = 'December 2026';

export interface FreeOption {
    kind: AiKind;
    name: string;
    /** the note's one line on what's free */
    free: string;
    /** the limits as the provider states them */
    limits: string;
    source: string;
}

/* alphabetical, as the maintainer asked: no ranking */
export const FREE_OPTIONS: readonly FreeOption[] = [
    {
        kind: 'gemini',
        name: 'Google Gemini',
        free: 'free tier with a Google account',
        limits: 'Free of charge on some models (the Flash and Flash-Lite ones), with daily limits. On the free tier Google uses what you send to improve its products, and people may read it.',
        source: 'https://aistudio.google.com/docs/pricing',
    },
    {
        kind: 'openrouter',
        name: 'OpenRouter',
        free: 'free models, limited per day',
        limits: 'Models whose name ends in ":free" cost nothing: 20 requests a minute, and 50 a day, or 1,000 a day once you have bought 10 credits.',
        source: 'https://openrouter.ai/docs/api/reference/limits',
    },
    {
        kind: 'local',
        name: 'Ollama / LM Studio',
        free: 'runs on your own computer, no account',
        limits: 'Free to download and run. How fast and how good the answers are depends on the computer and the model you pick.',
        source: 'https://docs.ollama.com/faq',
    },
];

/** What a type's row in Settings says under its name (SETTINGS-12); none for a paid-only API. */
export const KIND_LINE: Partial<Record<AiKind, string>> = {
    gemini: 'Has a free tier',
    openrouter: 'One key for many models, some free',
    litellm: 'Your own proxy',
    local: 'On your own PC, no charge',
    'openai-compatible': 'Any server that speaks the same format',
};

/** Where a provider gives out its keys (SETTINGS-834): a type with one address of its own. */
export const KEY_PAGE: Partial<Record<AiKind, string>> = {
    anthropic: 'https://platform.claude.com/keys/api-keys',
    openai: 'https://platform.openai.com/api-keys',
    gemini: 'https://aistudio.google.com/api-keys',
    openrouter: 'https://openrouter.ai/keys',
};

export type HelpTopic = AiKind | 'choose';

export interface HelpLink {
    label: string;
    url: string;
}

export interface HelpPage {
    title: string;
    /** short paragraphs or steps, in order */
    steps: readonly string[];
    links: readonly HelpLink[];
}

/* phones and tablets open GameSlate over https since 2026-12-18 (pairing.md), and a browser
 * lets an https page call no plain-http server; the PC's own page is plain http on loopback, and
 * nothing relays (decided 2026-12-18, PAIRING-38) */
const HTTP_NOTE =
    "A server of your own is reached by its plain http:// address on your network, from GameSlate in the PC's own browser. On a phone or tablet GameSlate is a secure (https) page, and a secure page can't call a plain-http server.";

export const HELP_PAGES: Record<HelpTopic, HelpPage> = {
    anthropic: {
        title: 'Anthropic API key',
        steps: [
            'Sign in to the Claude Console and open API keys, then press "Create key". The key is shown once: copy it.',
            "Give it a spending limit first: make a workspace for GameSlate, set the workspace's spend limit, and create the key in that workspace. Anthropic's workspaces page: you can assign API keys and resource limits to each workspace, and set its spend limits in the Console.",
            'Paste it here: it is checked by itself, at no cost. Then pick a model and a daily limit.',
            'The API is paid as you go, separately from any Claude subscription.',
            "A Claude Pro or Max subscription can't be used here: Anthropic doesn't allow subscriptions in other apps.",
        ],
        links: [
            { label: 'Claude Console: API keys', url: 'https://platform.claude.com/keys/api-keys' },
            {
                label: 'Anthropic: workspaces and their spend limits',
                url: 'https://platform.claude.com/docs/en/manage-claude/workspaces',
            },
            {
                label: "Anthropic's rule on subscriptions in other apps",
                url: 'https://code.claude.com/docs/en/legal-and-compliance',
            },
        ],
    },
    openai: {
        title: 'OpenAI API key',
        steps: [
            'Sign in to the OpenAI platform and open API keys, then create a new secret key and copy it.',
            'Give it a spending limit first: make a project for GameSlate with a spend limit and create the key in it. OpenAI\'s production best practices: you can "set custom rate and spend limits per project", and "to enforce a monthly cap, set a hard spend limit".',
            'Paste it here: it is checked by itself, at no cost. Then pick a model and a daily limit.',
            'The API is paid as you go, separately from a ChatGPT subscription.',
        ],
        links: [
            { label: 'OpenAI platform: API keys', url: 'https://platform.openai.com/api-keys' },
            {
                label: 'OpenAI: projects and spend limits',
                url: 'https://developers.openai.com/api/docs/guides/production-best-practices',
            },
        ],
    },
    gemini: {
        title: 'Google Gemini',
        steps: [
            'Open Google AI Studio with your Google account, go to API Keys and press "Create API key". Copy the key.',
            "On a paid key, set a spend cap: Google's billing page says you can set project-level spend caps on AI Studio's Spend page, and every key in the project counts toward it. Google calls it experimental, and usage can run past the cap.",
            'Paste it here: it is checked by itself, at no cost. Then pick a model and a daily limit.',
            'A Google AI Pro or Ultra subscription does not cover the API: its quota is for the AI Studio website only.',
            "On a paid key Google doesn't use what you send to improve its products.",
        ],
        links: [
            { label: 'Google AI Studio: API keys', url: 'https://aistudio.google.com/api-keys' },
            {
                label: 'Gemini API billing and spend caps',
                url: 'https://aistudio.google.com/docs/billing',
            },
            {
                label: 'Gemini API pricing and free tier',
                url: 'https://aistudio.google.com/docs/pricing',
            },
            {
                label: 'Gemini API terms (how data is used)',
                url: 'https://aistudio.google.com/docs/terms',
            },
            {
                label: 'Subscriptions and the API',
                url: 'https://aistudio.google.com/docs/google-ai-plans',
            },
        ],
    },
    openrouter: {
        title: 'OpenRouter',
        steps: [
            'Sign in to OpenRouter, open Keys and create a key. Copy it.',
            'Give the key a credit limit: OpenRouter\'s limits page describes "an optional spending cap configured on an individual API key", and a key that reaches it stops until it resets or you raise it.',
            'Paste it here: it is checked by itself, at no cost. Then pick a model (free ones end in ":free") and a daily limit.',
            'Settings shows what the key has used, as OpenRouter counts it, in credits.',
        ],
        links: [
            { label: 'OpenRouter: keys', url: 'https://openrouter.ai/keys' },
            { label: 'OpenRouter: limits', url: 'https://openrouter.ai/docs/api/reference/limits' },
        ],
    },
    litellm: {
        title: 'LiteLLM (self-hosted)',
        steps: [
            'Run the LiteLLM proxy with a master key and a database (virtual keys need both). It listens on port 4000.',
            'Make a virtual key for GameSlate with a budget: /key/generate with max_budget (US dollars) and budget_duration (for example "30d"), using the master key. Paste the virtual key here, not the master key.',
            "Allow GameSlate's address in the proxy's CORS setting: LITELLM_CORS_ORIGINS lists the origins allowed (all, unless you set it). Add this page's address if you set it.",
            "Put the proxy's address in Address (ending in /v1). The key is checked by itself; then pick a model and a daily limit.",
            "Settings shows the key's spend and budget when your LiteLLM version lets a key read its own info.",
            HTTP_NOTE,
        ],
        links: [
            {
                label: 'LiteLLM: virtual keys',
                url: 'https://docs.litellm.ai/docs/proxy/virtual_keys',
            },
            { label: 'LiteLLM: budgets', url: 'https://docs.litellm.ai/docs/proxy/key_budgets' },
            {
                label: 'LiteLLM: settings (CORS)',
                url: 'https://docs.litellm.ai/docs/proxy/config_settings',
            },
        ],
    },
    local: {
        title: 'Ollama / LM Studio (local)',
        steps: [
            "Ollama: let it listen on your network with OLLAMA_HOST=0.0.0.0:11434, and let GameSlate in with OLLAMA_ORIGINS set to this page's address (on Linux: systemctl edit ollama.service, add both as Environment lines, then restart it). The address here is http://<computer>:11434/v1.",
            'LM Studio: in the Developer tab, start the server and turn on "Enable CORS" and "Serve on Local Network". It uses port 1234: change the address here to http://<computer>:1234/v1.',
            'Pick a model you have downloaded. No key is needed.',
            HTTP_NOTE,
        ],
        links: [
            { label: 'Ollama: network and origins', url: 'https://docs.ollama.com/faq' },
            {
                label: 'Ollama: OpenAI-compatible API',
                url: 'https://docs.ollama.com/api/openai-compatibility',
            },
            {
                label: 'LM Studio: server settings',
                url: 'https://lmstudio.ai/docs/developer/core/server/settings',
            },
        ],
    },
    'openai-compatible': {
        title: 'Other OpenAI-compatible',
        steps: [
            'Any server that speaks the OpenAI Chat Completions API works: put its base address in Address (usually ending in /v1).',
            'Add a key if the server needs one, then pick a model, or type its name where the server has no list, and set a daily limit.',
            "The server must allow GameSlate's address (CORS), or the browser refuses its answers.",
            HTTP_NOTE,
        ],
        links: [],
    },
    choose: {
        title: 'How to choose',
        steps: [
            'Free to try:',
            'Google Gemini: the easiest free start, with a Google account. On the free tier Google may use what you send.',
            'Ollama / LM Studio: private and free, on your own computer. It needs a capable computer.',
            'OpenRouter: one key for many models. The free ones are open models with daily caps.',
            'Paid keys:',
            'Anthropic and OpenAI: their best models, paid as you go.',
        ],
        links: FREE_OPTIONS.map(o => ({ label: `${o.name}: what's free`, url: o.source })),
    },
};
