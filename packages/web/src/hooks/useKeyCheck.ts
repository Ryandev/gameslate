import { useEffect, useState } from 'react';
import { endpointId, hasNeededKey, type AiEndpoint, type LlmSettings } from '../ai/ai-settings.js';
import { checkKey, type FetchFn, type ModelList } from '../ai/llm-stream.js';
import { useLatest } from './useLatest.js';

/* the address and key must sit unchanged this long before anything is asked of the provider */
const SETTLE_MS = 600;

/** An address a request may go to: a whole http(s) URL with a host. */
export function isCompleteAddress(raw: string): boolean {
    try {
        const url = new URL(raw.trim());
        return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '';
    } catch {
        /* Recovered: not a URL (yet): nothing is asked */
        return false;
    }
}

/**
 * The endpoint the model list and usage figures may ask, once the address is complete, the key
 * there when the type needs one, and both unchanged for SETTLE_MS; null until then. The address
 * field hands its value on only when it loses focus (AddressField), so a half-typed address,
 * with the key, never reaches whatever host its prefix names.
 */
function useSettledEndpoint(s: LlmSettings): AiEndpoint | null {
    const [settled, setSettled] = useState<AiEndpoint | null>(null);
    const ready = isCompleteAddress(s.baseUrl) && hasNeededKey(s);
    const id = endpointId(s);
    /* the settings as they are when the timer fires; `id` says when they changed */
    const latest = useLatest(s);
    useEffect(() => {
        setSettled(null);
        if (!ready) return undefined;
        const timer = setTimeout(() => setSettled(latest.current), SETTLE_MS);
        return () => clearTimeout(timer);
    }, [id, ready, latest]);
    return settled;
}

/** A model list, with the endpoint (`endpointId`) it was fetched for. */
export interface EndpointModels {
    endpoint: string;
    list: ModelList;
}

/** The list, only while it is for the settings as they are now: the render after a switch of
 * type would otherwise show the old provider's list and prices (SETTINGS-37). */
export const currentModels = (models: EndpointModels | null, s: AiEndpoint): ModelList | null =>
    models !== null && models.endpoint === endpointId(s) ? models.list : null;

/** The key checked by itself once entered (SETTINGS-834): the provider's models for these
 * settings, why there are none, or null while it isn't known yet. */
export function useKeyCheck(s: LlmSettings, fetchFn: FetchFn) {
    const endpoint = useSettledEndpoint(s);
    const [models, setModels] = useState<EndpointModels | null>(null);
    const [tries, setTries] = useState(0);
    useEffect(() => {
        setModels(null);
        if (!endpoint) return undefined;
        let live = true;
        const id = endpointId(endpoint);
        /* it says a failure in its answer, never by throwing */
        void checkKey(endpoint, fetchFn).then(list => {
            if (live) setModels({ endpoint: id, list });
        });
        return () => {
            live = false;
        };
    }, [endpoint, fetchFn, tries]);
    return {
        endpoint,
        models: currentModels(models, s),
        checkAgain: () => setTries(n => n + 1),
    };
}
