import { AI_KIND_INFO, type AiKind } from './ai-settings.js';
import { modelName } from './ai-models.js';

/*
 * A model that can't answer now (SETTINGS-839, 840): the provider turned the request away, or no
 * answer came in time. Told apart from every other failure, because the player's key and settings
 * are fine and another model may answer. A 429 is not one: it can be the player's own quota, so it
 * keeps the provider's words.
 */

export interface BusyModel {
    kind: AiKind;
    /** the model that was asked, as it was sent */
    model: string;
    /** the provider said so; or in the time a question may take it said nothing, or gave only signs
     * of life (a ping, a thinking model's event) and no words */
    why: 'turned-away' | 'silent' | 'wordless';
}

/* 503; a gateway that gave up waiting; and Anthropic's own "overloaded"
 * (platform.claude.com/docs/en/api/errors) */
const BUSY_STATUS: ReadonlySet<number> = new Set([503, 504, 529]);
export const isBusyStatus = (status: number): boolean => BUSY_STATUS.has(status);

const PROVIDER_NAME: Partial<Record<AiKind, string>> = {
    anthropic: 'Anthropic',
    openai: 'OpenAI',
    gemini: 'Google',
    openrouter: 'OpenRouter',
};
/** Who answers for this type: the company, or the player's own server. */
export const providerName = (kind: AiKind): string => PROVIDER_NAME[kind] ?? 'Your AI server';

export const busyTitle = (b: BusyModel): string =>
    `${modelName(b.kind, b.model)} ${b.why === 'turned-away' ? 'is busy' : "didn't answer in time"}`;
export function busyWords(b: BusyModel): string {
    const who = providerName(b.kind);
    const { key, noCharge } = AI_KIND_INFO[b.kind];
    const charge = noCharge === undefined ? ' It may still charge for the question.' : '';
    if (b.why === 'silent') return `${who} sent nothing back.${charge}`;
    if (b.why === 'wordless')
        return `${who} was still at work, but no words of an answer came.${charge}`;
    return `${who} is turning requests away for now.${key === 'required' ? ' Your key is fine.' : ''}`;
}

export class AiBusyError extends Error {
    constructor(readonly busy: BusyModel) {
        super(`${busyTitle(busy)}. ${busyWords(busy)}`);
        this.name = 'AiBusyError';
    }
}

/** How long a question waits in silence for its first words (SETTINGS-839). Anything that arrives, a
 * thinking model's event or a keep-alive, starts the wait again. */
export const FIRST_WORDS_MS = 120_000;
/** The same for a server of the player's own, which may first load the model from its disk. */
export const OWN_SERVER_FIRST_WORDS_MS = 300_000;
/** The most a question waits for its first words in all, whatever else arrives meanwhile. */
export const FIRST_WORDS_CAP_MS = 600_000;
/** How long a request that costs nothing (the model list, the key's usage) may take in all. */
export const FREE_REQUEST_MS = 20_000;

export const firstWordsMs = (kind: AiKind): number =>
    AI_KIND_INFO[kind].editableAddress ? OWN_SERVER_FIRST_WORDS_MS : FIRST_WORDS_MS;

/** A wait that ends: `signal` stops the request itself when it does, or when the caller stops. */
export interface Patience {
    signal: AbortSignal;
    /** the promise's own end, or the error once the time is up, whichever comes first */
    wait: <T>(p: Promise<T>) => Promise<T>;
    /** something arrived: the silence starts again, the time in all doesn't */
    heard: () => void;
    /** neither time runs any more; the caller's stop still does */
    enough: () => void;
}

export interface PatienceLimits {
    silenceMs: number;
    /** the most in all, for a wait that `heard` starts again */
    capMs?: number;
}

export function patience(
    { silenceMs, capMs }: PatienceLimits,
    timeUp: (heardAny: boolean) => Error,
    stop?: AbortSignal,
): Patience {
    const ctl = new AbortController();
    /* by hand: AbortSignal.any is missing from the older Safaris GameSlate runs in */
    if (stop?.aborted) ctl.abort();
    else stop?.addEventListener('abort', () => ctl.abort(), { once: true });
    let heardAny = false;
    let giveUp: (err: Error) => void = () => undefined;
    const over = new Promise<never>((_resolve, reject) => {
        giveUp = reject;
    });
    /* handled where it is waited on; a time up between two waits is no unhandled rejection */
    over.catch(() => undefined);
    const end = () => {
        giveUp(timeUp(heardAny));
        ctl.abort();
    };
    const cap = capMs === undefined ? undefined : setTimeout(end, capMs);
    let silence: ReturnType<typeof setTimeout> | null = setTimeout(end, silenceMs);
    return {
        signal: ctl.signal,
        wait: p => Promise.race([p, over]),
        heard: () => {
            heardAny = true;
            if (silence === null) return;
            clearTimeout(silence);
            silence = setTimeout(end, silenceMs);
        },
        enough: () => {
            if (silence !== null) clearTimeout(silence);
            silence = null;
            clearTimeout(cap);
        },
    };
}
