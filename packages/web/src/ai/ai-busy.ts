import { AI_KIND_INFO, type AiKind } from './ai-settings.js';
import { modelName } from './ai-models.js';

/*
 * A model that can't answer now (SETTINGS-839, 840): the provider turned the request away, or said
 * nothing for too long. Told apart from every other failure, because the player's key and settings
 * are fine and another model may answer. A 429 is not one: it can be the player's own quota, so it
 * keeps the provider's words.
 */

export interface BusyModel {
    kind: AiKind;
    /** the model that was asked, as it was sent */
    model: string;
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

export const busyTitle = (b: BusyModel): string => `${modelName(b.kind, b.model)} is busy`;
export const busyWords = (b: BusyModel): string =>
    `${providerName(b.kind)} is turning requests away for now.${AI_KIND_INFO[b.kind].key === 'required' ? ' Your key is fine.' : ''}`;

export class AiBusyError extends Error {
    constructor(readonly busy: BusyModel) {
        super(`${busyTitle(busy)}. ${busyWords(busy)}`);
        this.name = 'AiBusyError';
    }
}

/** How long a chat waits in silence for its first words (SETTINGS-839). A model that is thinking
 * sends events meanwhile, and each starts the wait again. */
export const FIRST_WORDS_MS = 45_000;
/** The same for a server of the player's own, which may first load the model from its disk. */
export const OWN_SERVER_FIRST_WORDS_MS = 300_000;
/** How long a request that costs nothing (the model list, the key's usage) may take in all. */
export const FREE_REQUEST_MS = 20_000;

export const firstWordsMs = (kind: AiKind): number =>
    AI_KIND_INFO[kind].editableAddress ? OWN_SERVER_FIRST_WORDS_MS : FIRST_WORDS_MS;

/** A wait that ends: `signal` stops the request itself when it does, or when the caller stops. */
export interface Patience {
    signal: AbortSignal;
    /** the promise's own end, or the error once the time is up, whichever comes first */
    wait: <T>(p: Promise<T>) => Promise<T>;
    /** something arrived: the time starts again */
    heard: () => void;
    /** the time no longer runs; the caller's stop still does */
    enough: () => void;
}

export function patience(ms: number, timeUp: () => Error, stop?: AbortSignal): Patience {
    const ctl = new AbortController();
    /* by hand: AbortSignal.any is missing from the older Safaris GameSlate runs in */
    if (stop?.aborted) ctl.abort();
    else stop?.addEventListener('abort', () => ctl.abort(), { once: true });
    let giveUp: (err: Error) => void = () => undefined;
    const over = new Promise<never>((_resolve, reject) => {
        giveUp = reject;
    });
    /* handled where it is waited on; a time up between two waits is no unhandled rejection */
    over.catch(() => undefined);
    const start = () =>
        setTimeout(() => {
            giveUp(timeUp());
            ctl.abort();
        }, ms);
    let timer: ReturnType<typeof setTimeout> | null = start();
    const enough = () => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
    };
    return {
        signal: ctl.signal,
        wait: p => Promise.race([p, over]),
        heard: () => {
            if (timer === null) return;
            clearTimeout(timer);
            timer = start();
        },
        enough,
    };
}
