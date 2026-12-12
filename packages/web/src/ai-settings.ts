import { z } from 'zod';

/*
 * Which AI the chat talks to, set per device in Settings → Chat AI and kept in its localStorage
 * (never sent to the gaming PC: SETTINGS-17). Seven types of key over two wire formats: the
 * Anthropic Messages API and the OpenAI Chat Completions API. A type only fills in the address;
 * the request is the protocol's.
 */

export const AI_KINDS = [
    'anthropic',
    'openai',
    'gemini',
    'openrouter',
    'litellm',
    'local',
    'openai-compatible',
] as const;
export type AiKind = (typeof AI_KINDS)[number];

export type AiProtocol = 'anthropic' | 'openai';
/** What the type asks for: a key it can't work without, one it may take, or none. */
export type KeyNeed = 'required' | 'optional' | 'none';
/** Where usage comes from: the provider's own count, or the device counting each reply. */
export type UsageSource = 'openrouter-key' | 'litellm-key' | 'device';

export interface AiKindInfo {
    /** the dropdown's words (SETTINGS-12) */
    label: string;
    protocol: AiProtocol;
    key: KeyNeed;
    keyLabel: string;
    /** the address is the player's to set (self-hosted and other servers) */
    editableAddress: boolean;
    /** the address filled in when the type is chosen; the page's host for a server on the LAN */
    defaultAddress: (pageHost: string) => string;
    defaultModel: string;
    /** the model for short calls (Fast responses); undefined: the chosen model */
    fastModel?: string;
    usage: UsageSource;
}

const ANTHROPIC_ADDRESS = 'https://api.anthropic.com';
const GEMINI_OPENAI_ADDRESS = 'https://generativelanguage.googleapis.com/v1beta/openai';
export const ANTHROPIC_DEFAULT_MODEL = 'claude-sonnet-5-5';
export const ANTHROPIC_FAST_MODEL = 'claude-haiku-4-5';
/* LiteLLM's proxy listens on 4000 (docs.litellm.ai/docs/proxy/virtual_keys) and Ollama on 11434
 * (docs.ollama.com/faq); the page's host is the gaming PC, the usual place for one on the LAN. */
const LITELLM_PORT = 4000;
const OLLAMA_PORT = 11434;

export const AI_KIND_INFO: Record<AiKind, AiKindInfo> = {
    anthropic: {
        label: 'Anthropic API key',
        protocol: 'anthropic',
        key: 'required',
        keyLabel: 'API key',
        editableAddress: false,
        defaultAddress: () => ANTHROPIC_ADDRESS,
        defaultModel: ANTHROPIC_DEFAULT_MODEL,
        fastModel: ANTHROPIC_FAST_MODEL,
        usage: 'device',
    },
    openai: {
        label: 'OpenAI API key',
        protocol: 'openai',
        key: 'required',
        keyLabel: 'API key',
        editableAddress: false,
        defaultAddress: () => 'https://api.openai.com/v1',
        defaultModel: '',
        usage: 'device',
    },
    gemini: {
        label: 'Google Gemini',
        protocol: 'openai',
        key: 'required',
        keyLabel: 'API key',
        editableAddress: false,
        /* Gemini's OpenAI-compatible endpoint (aistudio.google.com/docs/openai, 2026-12-12) */
        defaultAddress: () => GEMINI_OPENAI_ADDRESS,
        defaultModel: '',
        usage: 'device',
    },
    openrouter: {
        label: 'OpenRouter',
        protocol: 'openai',
        key: 'required',
        keyLabel: 'API key',
        editableAddress: false,
        defaultAddress: () => 'https://openrouter.ai/api/v1',
        defaultModel: '',
        usage: 'openrouter-key',
    },
    litellm: {
        label: 'LiteLLM (self-hosted)',
        protocol: 'openai',
        key: 'required',
        keyLabel: 'Virtual key',
        editableAddress: true,
        defaultAddress: host => `http://${host}:${LITELLM_PORT}/v1`,
        defaultModel: '',
        usage: 'litellm-key',
    },
    local: {
        label: 'Ollama / LM Studio (local)',
        protocol: 'openai',
        key: 'none',
        keyLabel: '',
        editableAddress: true,
        defaultAddress: host => `http://${host}:${OLLAMA_PORT}/v1`,
        defaultModel: '',
        usage: 'device',
    },
    'openai-compatible': {
        label: 'Other OpenAI-compatible',
        protocol: 'openai',
        key: 'optional',
        keyLabel: 'API key (optional)',
        editableAddress: true,
        defaultAddress: () => '',
        defaultModel: '',
        usage: 'device',
    },
};

const TokenLimitSchema = z.number().int().positive().optional();

export const LlmSettingsSchema = z.object({
    kind: z.enum(AI_KINDS),
    apiKey: z.string(),
    /** the OpenAI-style base URL (`…/v1`), or Anthropic's API origin */
    baseUrl: z.string(),
    model: z.string(),
    /** a key saved before couldn't carry over (a Claude subscription token): Settings says so
     * until a new key is typed (SETTINGS-18) */
    keyNotCarried: z.literal('subscription').optional(),
    /** optional caps on this device's own count, in tokens (SETTINGS-11) */
    tokensPerDay: TokenLimitSchema,
    tokensPerMonth: TokenLimitSchema,
});
export type LlmSettings = z.infer<typeof LlmSettingsSchema>;

/* What devices saved before 2026-12-12: a provider, a model and a key. */
const LegacyLlmSettingsSchema = z.object({
    provider: z.enum(['gemini', 'anthropic', 'openrouter']),
    model: z.string(),
    apiKey: z.string(),
});
type LegacyLlmSettings = z.infer<typeof LegacyLlmSettingsSchema>;

/* the model each provider used before 2026-12-12 when its field was left empty */
const LEGACY_DEFAULT_MODEL: Record<LegacyLlmSettings['provider'], string> = {
    gemini: 'gemini-2.5-flash',
    anthropic: 'claude-sonnet-5-5',
    openrouter: 'google/gemini-2.5-flash',
};

export const isSubscriptionToken = (key: string) => key.trim().startsWith('sk-ant-oat');

/** The settings a type starts from: its address and model, the key carried over. */
export function settingsForKind(
    kind: AiKind,
    pageHost: string,
    from?: Pick<LlmSettings, 'apiKey' | 'tokensPerDay' | 'tokensPerMonth'>,
): LlmSettings {
    const info = AI_KIND_INFO[kind];
    return {
        kind,
        apiKey: info.key === 'none' ? '' : (from?.apiKey ?? ''),
        baseUrl: info.defaultAddress(pageHost),
        model: info.defaultModel,
        tokensPerDay: from?.tokensPerDay,
        tokensPerMonth: from?.tokensPerMonth,
    };
}

/** SETTINGS-18: a saved key keeps working as the matching type, except a Claude subscription
 * token, which third-party apps may not use (code.claude.com/docs/en/legal-and-compliance). */
function migrateLegacy(old: LegacyLlmSettings, pageHost: string): LlmSettings {
    const key = old.apiKey.trim();
    /* an empty model meant the provider's default then: keep answering on it */
    const model = old.model.trim() || LEGACY_DEFAULT_MODEL[old.provider];
    switch (old.provider) {
        case 'anthropic':
            if (isSubscriptionToken(key)) {
                return { ...settingsForKind('anthropic', pageHost), keyNotCarried: 'subscription' };
            }
            return { ...settingsForKind('anthropic', pageHost, { apiKey: key }), model };
        case 'openrouter':
            return { ...settingsForKind('openrouter', pageHost, { apiKey: key }), model };
        case 'gemini':
            return { ...settingsForKind('gemini', pageHost, { apiKey: key }), model };
    }
}

/* SETTINGS-21: Settings hides a fixed type's address, so a stored one (a crafted `#carry=` link
 * can write it) would send the key where the player can't see. Only the type's own is used. */
function withVisibleAddress(s: LlmSettings, pageHost: string): LlmSettings {
    const info = AI_KIND_INFO[s.kind];
    return info.editableAddress ? s : { ...s, baseUrl: info.defaultAddress(pageHost) };
}

/** The device's AI settings from what localStorage held (untrusted): today's shape, an older one
 * carried over, or the default (an Anthropic API key). */
export function llmSettingsFromSaved(raw: unknown, pageHost: string): LlmSettings {
    const now = LlmSettingsSchema.safeParse(raw);
    if (now.success) return withVisibleAddress(now.data, pageHost);
    const old = LegacyLlmSettingsSchema.safeParse(raw);
    if (old.success) return migrateLegacy(old.data, pageHost);
    return settingsForKind('anthropic', pageHost);
}

/** Why chat can't use these settings yet, in the player's words; null when it can. */
export function settingsProblem(s: LlmSettings): string | null {
    const info = AI_KIND_INFO[s.kind];
    if (info.key === 'required' && !s.apiKey.trim()) return 'No AI key is set on this device.';
    if (!s.baseUrl.trim()) return 'No address is set for this AI.';
    if (!s.model.trim()) return 'No model is chosen for this AI.';
    return null;
}

/** The model a call uses: the type's fast model for short calls, where it has one. */
export function modelFor(s: LlmSettings, fast: boolean): string {
    const fastModel = AI_KIND_INFO[s.kind].fastModel;
    return fast && fastModel ? fastModel : s.model.trim();
}
