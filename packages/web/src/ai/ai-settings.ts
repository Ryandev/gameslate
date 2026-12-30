import { z } from 'zod';
import { HIDDEN, hideKeyShapes, holdsKeyShape, wrongAiForKey } from './key-shapes.js';
import { limitMessage, limitState, type UsageRecord } from './llm-usage.js';
import { isOwnNetworkAddress } from '../connection/own-network.js';
import * as page from '../connection/secure-page.js';
import { guard } from '@gameslate/sdk';

/*
 * Which AI the chat talks to, set per device in Settings → Chat AI and kept in its localStorage
 * (never sent to the gaming PC: SETTINGS-17). Seven types of key over two wire formats: the
 * Anthropic Messages API and the OpenAI Chat Completions API. A type only fills in the address;
 * the request is the protocol's.
 *
 * This module is the one door for the key (SETTINGS-24): it alone reads `apiKey` and the stored
 * settings, and it attaches the key to a request only after checking where the request goes.
 * ESLint refuses `apiKey` and the storage entry in any other web file.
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
    /** each reply's usage says what it was charged (SETTINGS-33) */
    replyCost?: true;
    /** why this type needs no usage limit (SETTINGS-34): it costs nothing per token. Every
     * other type spends the player's money, so chat needs a limit before it sends anything. */
    noCharge?: string;
    /** where a dollar estimate's prices come from (SETTINGS-37): the provider's model list,
     * GameSlate's own price table (ai-prices.ts), or nowhere */
    prices: PriceSource;
}

export type PriceSource = 'model-list' | 'table' | 'none';

const ANTHROPIC_ADDRESS = 'https://api.anthropic.com';
const GEMINI_OPENAI_ADDRESS = 'https://generativelanguage.googleapis.com/v1beta/openai';
const ANTHROPIC_FAST_MODEL = 'claude-haiku-5-5';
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
        defaultModel: 'claude-sonnet-5-6',
        fastModel: ANTHROPIC_FAST_MODEL,
        usage: 'device',
        prices: 'table',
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
        prices: 'table',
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
        prices: 'table',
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
        replyCost: true,
        prices: 'model-list',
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
        prices: 'none',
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
        noCharge: 'This AI runs on your own machine: no charge.',
        prices: 'none',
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
        prices: 'none',
    },
};

const TokenLimitSchema = z.number().int().positive().optional();

export const LlmSettingsSchema = z.object({
    kind: z.enum(AI_KINDS),
    apiKey: z.string(),
    /** the OpenAI-style base URL (`…/v1`), or Anthropic's API origin */
    baseUrl: z.string(),
    model: z.string(),
    /** a key saved before couldn't carry over (a Claude subscription token, SETTINGS-18), or the
     * settings came from another address without it (SETTINGS-27): Settings says so until a new
     * key is typed */
    keyNotCarried: z.enum(['subscription', 'moved']).optional(),
    /** caps on this device's own count, in tokens (SETTINGS-11); a type that charges needs at
     * least one before chat sends anything (SETTINGS-34). Absent means not chosen, never
     * unlimited. */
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

/** What chat says when a type that charges has no limit chosen (SETTINGS-36). */
export const LIMIT_NEEDED_MESSAGE = 'Set a usage limit in Settings → Chat AI to start chatting.';

/* the page's host, the gaming PC's; none outside a browser */
const pageHostNow = (): string => (typeof location === 'undefined' ? '' : location.hostname);

/**
 * Whether these settings need no usage limit (SETTINGS-34): a type with no charge, at an address
 * on the player's own machine or network. Ollama / LM Studio pointed anywhere else may be a paid
 * proxy, so it needs a limit like any other type.
 */
export const limitExempt = (
    s: Pick<LlmSettings, 'kind' | 'baseUrl'>,
    pageHost: string = pageHostNow(),
): boolean =>
    AI_KIND_INFO[s.kind].noCharge !== undefined && isOwnNetworkAddress(s.baseUrl, pageHost);

/** Whether the settings have the limit they need. */
export const hasNeededLimit = (
    s: Pick<LlmSettings, 'kind' | 'baseUrl' | 'tokensPerDay' | 'tokensPerMonth'>,
    pageHost: string = pageHostNow(),
): boolean =>
    limitExempt(s, pageHost) || s.tokensPerDay !== undefined || s.tokensPerMonth !== undefined;

/** Whether the AI is set up but stopped only for want of a usage limit: what Chat and Settings
 * ask the player to fix (SETTINGS-36). */
export const limitNeeded = (s: LlmSettings, pageHost: string = pageHostNow()): boolean =>
    settingsProblem(s) === null && !hasNeededLimit(s, pageHost);

/** The model a call uses: the type's fast model for short calls, where it has one. */
export function modelFor(s: LlmSettings, fast: boolean): string {
    const fastModel = AI_KIND_INFO[s.kind].fastModel;
    return fast && fastModel ? fastModel : s.model.trim();
}

/* ---- The one door (SETTINGS-24) ---- */

/** Where this device keeps its AI settings: read and written only here. */
const LLM_SETTINGS_KEY = 'gameslate.llmSettings';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The device's AI settings, from its storage. */
export function loadLlmSettings(
    pageHost: string,
    storage: Pick<Storage, 'getItem'> = localStorage,
): LlmSettings {
    let raw: unknown;
    try {
        raw = JSON.parse(storage.getItem(LLM_SETTINGS_KEY) ?? 'null');
    } catch {
        /* Recovered: not JSON (hand-edited): the default, as on a new device */
        raw = undefined;
    }
    return llmSettingsFromSaved(raw, pageHost);
}

export function saveLlmSettings(s: LlmSettings, storage: Store = localStorage): void {
    storage.setItem(LLM_SETTINGS_KEY, JSON.stringify(s));
}

/** The key, for the key field in Settings (a password field: shown masked, SETTINGS-28). */
export const keyFieldValue = (s: LlmSettings): string => s.apiKey;

/** The settings with a newly typed key; a note that a key is missing goes with it. */
export const withApiKey = (s: LlmSettings, key: string): LlmSettings => ({
    ...s,
    apiKey: key,
    keyNotCarried: undefined,
});

/** The settings for another type, keeping the device's limits and never the old type's key. */
export function switchKind(s: LlmSettings, kind: AiKind, pageHost: string): LlmSettings {
    return settingsForKind(kind, pageHost, {
        apiKey: '',
        tokensPerDay: s.tokensPerDay,
        tokensPerMonth: s.tokensPerMonth,
    });
}

/** What a call needs of the settings to reach the provider. */
export type AiEndpoint = Pick<LlmSettings, 'kind' | 'apiKey' | 'baseUrl'>;

/** Whether the endpoint has the key its type can't work without. */
export const hasNeededKey = (e: AiEndpoint): boolean =>
    AI_KIND_INFO[e.kind].key !== 'required' || e.apiKey.trim() !== '';

/** A short string that changes when the endpoint does, for React to compare (holds a hash of
 * the key, never the key). */
export function endpointId(e: AiEndpoint): string {
    let h = 0;
    for (const ch of e.apiKey) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
    return `${e.kind} ${e.baseUrl} ${h}`;
}

const originOf = (url: string): string | null => {
    try {
        return new URL(url.trim()).origin;
    } catch {
        /* Recovered: an address that doesn't parse has no origin, so null. */
        return null;
    }
};

/** The only origin the key may go to (SETTINGS-25): a fixed type's own, hard-coded; an editable
 * type's, the address the player saved and Settings shows. */
function keyOrigin(e: AiEndpoint): string | null {
    const info = AI_KIND_INFO[e.kind];
    return originOf(info.editableAddress ? e.baseUrl : info.defaultAddress(''));
}

/** Why this key is another AI's than the one it was typed for (SETTINGS-25); null when it isn't, or
 * when it goes to the player's own server, which may take any key. */
export const otherAiKeyProblem = (e: AiEndpoint): string | null =>
    AI_KIND_INFO[e.kind].editableAddress ? null : wrongAiForKey(e.kind, e.apiKey);

/** Why a request to `url` may not carry this endpoint's key, in the player's words; null when
 * it may. `pageOrigin` is the gaming PC's page (SETTINGS-26). */
export function keyDestinationProblem(
    e: AiEndpoint,
    url: string,
    pageOrigin: string,
): string | null {
    const target = originOf(url);
    const allowed = keyOrigin(e);
    if (target === null || allowed === null || target !== allowed) {
        return `Your AI key only goes to ${allowed ?? 'the address in Settings'}, so GameSlate didn't send this request to ${target ?? url}.`;
    }
    const otherAi = otherAiKeyProblem(e);
    if (otherAi !== null) return otherAi;
    /* SETTINGS-34: a paid provider's own server is never "local", so it can't skip the limit */
    if (e.kind === 'local' && FIXED_HOSTS.has(new URL(target).hostname)) {
        return `${new URL(target).hostname} is a paid provider, not a server of your own: choose its own type in Settings → Chat AI.`;
    }
    if (target.startsWith('https:') && !HTTPS_ORIGINS.has(target)) {
        return `GameSlate reaches a server of your own only by an http:// address on your network: the page may use https only for ${HTTPS_PROVIDERS}. Change the address in Settings → Chat AI.`;
    }
    /* the daemon answers on its port under every name it has (IP, .local), so the port is what
     * marks it, not the exact origin (SETTINGS-26) */
    if (e.apiKey.trim() && pageOrigin && portOf(target) === portOf(pageOrigin)) {
        return "Your AI key is never sent to the gaming PC: this AI's address is GameSlate's own. Change the address in Settings → Chat AI.";
    }
    return page.mixedContentProblem(target, pageOrigin);
}

/* The https origins the page may reach (the CSP's connect-src, AI_PROVIDER_ORIGINS in the
 * daemon's file-routes.ts, held equal by tests/csp-providers.test.ts): the fixed types' own. */
const FIXED_KINDS = AI_KINDS.filter(k => !AI_KIND_INFO[k].editableAddress);
const HTTPS_ORIGINS = new Set(
    FIXED_KINDS.map(k => keyOrigin({ kind: k, apiKey: '', baseUrl: '' })),
);
const FIXED_HOSTS = new Set(
    FIXED_KINDS.map(k => new URL(AI_KIND_INFO[k].defaultAddress('')).hostname),
);
const HTTPS_PROVIDERS = FIXED_KINDS.map(k => AI_KIND_INFO[k].label.replace(/ API key$/, '')).join(
    ', ',
);

/** An origin's port, the scheme's default when it names none. */
function portOf(origin: string): string {
    const url = new URL(origin);
    return url.port || (url.protocol === 'https:' ? '443' : '80');
}

/* The current API version, and the key as a Bearer token: https://platform.claude.com/docs/en/api/overview
 * (Bearer takes "an access token or a Developer API key"; x-api-key is the legacy fallback). */
export const ANTHROPIC_VERSION = '2026-10-21';

/* The only requests that cost nothing: a GET of the model list or of the key's own usage.
 * Anything else goes through spendingHeaders and its limit (SETTINGS-36). */
const FREE_PATH = /\/(models|key|key\/info)$/;
const isFreeRequest = (req: FreeRequest): boolean => {
    try {
        return req.method === 'GET' && FREE_PATH.test(new URL(req.url.trim()).pathname);
    } catch {
        /* Recovered: not a URL: not one of the free requests */
        return false;
    }
};

/** A request that costs nothing: the model list, or the key's usage. */
export interface FreeRequest {
    method: 'GET';
    url: string;
}

/** This device's count, as of now, for the limit check at the door. */
export interface SpendCheck {
    usage: UsageRecord;
    now: Date;
}

/**
 * The headers a request that spends (a chat reply, the Test button) carries: refused, in plain
 * words, while it needs a limit and none is chosen, or once a limit is reached (SETTINGS-36),
 * then checked for where it goes like any keyed request. Checked here, at the door, so no
 * screen or caller can send a paid request past a limit.
 */
export function spendingHeaders(
    s: LlmSettings,
    url: string,
    spend: SpendCheck,
    pageOrigin: string = page.pageOriginNow(),
): Record<string, string> {
    /* a server the page can't reach is said first: no limit would make it answer */
    page.throwIfUnreachable(url, pageOrigin);
    guard(hasNeededLimit(s, page.hostOfOrigin(pageOrigin)), LIMIT_NEEDED_MESSAGE);
    /* a reached limit's message always exists; 'near' only warns, in the reply */
    const state = limitState(spend.usage, s, spend.now);
    const stopped = state.status === 'reached' ? limitMessage(state) : null;
    guard(!stopped, () => `${stopped}`);
    return headersFor(s, url, pageOrigin);
}

/**
 * The headers a request that costs nothing (the model list, the provider's usage) carries, the
 * key among them, once the destination is checked: throws, in plain words, when the key may not
 * go there (SETTINGS-25, SETTINGS-26), or when it isn't a GET of the model list or the key's
 * usage (SETTINGS-36: everything else goes through spendingHeaders).
 * `anthropic` adds the API version and the browser opt-in header that lets a page call the API
 * at all (platform.claude.com/docs/en/manage-claude/authentication#browser-based-applications).
 */
export function keyedHeaders(
    e: AiEndpoint,
    req: FreeRequest,
    pageOrigin: string = page.pageOriginNow(),
): Record<string, string> {
    guard(
        isFreeRequest(req),
        'GameSlate sends a request that may cost money only once a usage limit is checked.',
    );
    return headersFor(e, req.url, pageOrigin);
}

function headersFor(e: AiEndpoint, url: string, pageOrigin: string): Record<string, string> {
    const problem = keyDestinationProblem(e, url, pageOrigin);
    guard(!problem, () => `${problem}`);
    const key = e.apiKey.trim();
    const auth: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {};
    if (AI_KIND_INFO[e.kind].protocol === 'anthropic') {
        return {
            'content-type': 'application/json',
            ...auth,
            'anthropic-version': ANTHROPIC_VERSION,
            'anthropic-dangerous-direct-browser-access': 'true',
        };
    }
    return { 'content-type': 'application/json', ...auth };
}

/* a shorter "key" (a local server's "x") would be found in ordinary words */
const MIN_HIDDEN_KEY = 4;

/** Text to show the player (a provider's error, a network failure), with the key and anything
 * shaped like one taken out (SETTINGS-28). */
export function hideKey(e: AiEndpoint, text: string): string {
    const key = e.apiKey.trim();
    const withoutKey = key.length >= MIN_HIDDEN_KEY ? text.split(key).join(HIDDEN) : text;
    return hideKeyShapes(withoutKey);
}

/** Whether a text the player didn't type as this question holds this device's key or anything shaped
 * like one: it is never sent (CHAT-30). */
export function holdsKey(e: AiEndpoint, text: string): boolean {
    const key = e.apiKey.trim();
    return holdsKeyShape(text) || (key.length >= MIN_HIDDEN_KEY && text.includes(key));
}

/** The settings for a `#carry=` link (hostSwitch.ts), without the key (SETTINGS-27): whether
 * there was one goes instead, so the new address asks for it only then. Null when none are saved. */
export function carriedLlmSettings(storage: Pick<Storage, 'getItem'>): string | null {
    if (storage.getItem(LLM_SETTINGS_KEY) === null) return null;
    const { apiKey, ...rest } = loadLlmSettings('', storage);
    return JSON.stringify({ ...rest, hadKey: apiKey.trim() !== '' });
}

/* The address may be left out: the carry never uses it (llmSettingsFromCarried sets the type's
 * own), and the landing page's carry (PAIRING-06) doesn't send it. */
const CarriedLlmSettingsSchema = LlmSettingsSchema.omit({ apiKey: true }).extend({
    baseUrl: z.string().default(''),
    hadKey: z.boolean().optional(),
});

/* The older provider shape as the landing page carries it (PAIRING-06): with no key, only
 * whether there was one, or that it was a subscription token (SETTINGS-18). A tab opened before
 * 2026-12-12 sent it with the key. A carry with neither can't say whether a key needs typing. */
const CarriedLegacySchema = LegacyLlmSettingsSchema.partial({ apiKey: true })
    .extend({
        hadKey: z.boolean().optional(),
        keyNotCarried: LlmSettingsSchema.shape.keyNotCarried,
    })
    .refine(c => c.apiKey !== undefined || c.hadKey !== undefined);

/* What a carry link held: today's shape, or one from a tab opened before 2026-12-12, which
 * carried the whole stored settings, key included (today's or the older provider shape). */
function readCarried(raw: unknown, pageHost: string): { s: LlmSettings; hadKey: boolean } {
    const now = CarriedLlmSettingsSchema.safeParse(raw);
    if (now.success) {
        const { hadKey, ...rest } = now.data;
        const old = LlmSettingsSchema.safeParse(raw);
        const keyThere = hadKey ?? (old.success && old.data.apiKey.trim() !== '');
        return { s: { ...rest, apiKey: '' }, hadKey: keyThere };
    }
    const { hadKey, apiKey = '', ...legacy } = CarriedLegacySchema.parse(raw);
    const s = migrateLegacy({ ...legacy, apiKey }, pageHost);
    /* a subscription token migrates (or was carried, PAIRING-06) to no key and its own note,
     * which 'moved' mustn't replace */
    const keyNotCarried = legacy.keyNotCarried ?? s.keyNotCarried;
    return { s: { ...s, apiKey: '', keyNotCarried }, hadKey: hadKey ?? s.apiKey !== '' };
}

/** Where a `#carry=` link from a tab opened before 2026-12-12 held the AI settings: the storage
 * key itself, the whole settings with the key (hostSwitch.ts reads them through the door). */
export const LEGACY_CARRIED_LLM_KEY = LLM_SETTINGS_KEY;

/**
 * The settings a `#carry=` link brought (untrusted; throws on a shape it doesn't know), to store
 * with `saveLlmSettings`. A key is never taken from one. A self-hosted type's address starts again
 * from its default here (SETTINGS-27): a link can't point the key the player types next at a
 * server of its choosing, and the usage limits arrive as not chosen. Settings asks for the key
 * again only when the device had one.
 */
export function llmSettingsFromCarried(raw: string, pageHost: string): LlmSettings {
    const { s, hadKey } = readCarried(JSON.parse(raw), pageHost);
    const info = AI_KIND_INFO[s.kind];
    return {
        ...s,
        apiKey: '',
        baseUrl: info.defaultAddress(pageHost),
        keyNotCarried: hadKey && info.key !== 'none' ? 'moved' : s.keyNotCarried,
        /* the player chooses the limits on this device: a link can't (SETTINGS-27) */
        tokensPerDay: undefined,
        tokensPerMonth: undefined,
    };
}
