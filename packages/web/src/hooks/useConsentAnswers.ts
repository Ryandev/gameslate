import { useCallback, useEffect, useState } from 'react';
import { guard } from '@gameslate/sdk';
import { ConsentAnswersSchema, type ConsentAnswers } from '../session/consent-messages.js';

/*
 * What the player answered when a plugin first asked to read a game, as Settings lists it
 * (docs/specs/settings.md, SETTINGS-119): read from the PC while the screen may change settings,
 * and forgotten one at a time. Forgetting makes the PC ask again at the next attach.
 */

const POLL_MS = 5000;

export interface ConsentAnswersApi {
    answers: ConsentAnswers['answers'] | null;
    /** the last read's or forget's problem, shown to the player */
    error: string | null;
    /** throws nothing: a refusal is shown as `error` */
    forget: (pluginId: string, gameId: string) => Promise<void>;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function reasonOf(resp: Response): Promise<string> {
    const body: unknown = await resp.json().catch(() => null);
    const message =
        typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : '';
    return message || `HTTP ${resp.status}`;
}

export function useConsentAnswers(active: boolean): ConsentAnswersApi {
    const [answers, setAnswers] = useState<ConsentAnswers['answers'] | null>(null);
    const [error, setError] = useState<string | null>(null);

    const read = useCallback(async () => {
        const resp = await fetch('/api/plugins/answers', { cache: 'no-store' });
        const why = resp.ok ? '' : await reasonOf(resp);
        guard(resp.ok, () => why);
        setAnswers(ConsentAnswersSchema.parse(await resp.json()).answers);
    }, []);

    useEffect(() => {
        if (!active) return;
        let stopped = false;
        const tick = () =>
            read().then(
                () => !stopped && setError(null),
                (e: unknown) => !stopped && setError(errorText(e)),
            );
        void tick();
        const timer = window.setInterval(() => void tick(), POLL_MS);
        return () => {
            stopped = true;
            window.clearInterval(timer);
        };
    }, [active, read]);

    const forget = useCallback(
        async (pluginId: string, gameId: string) => {
            try {
                const resp = await fetch('/api/plugins/consent-forget', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ pluginId, gameId }),
                });
                const why = resp.ok ? '' : await reasonOf(resp);
                guard(resp.ok, () => why);
                await read();
                setError(null);
            } catch (e) {
                /* Recovered: the player is told why it wasn't forgotten (error), and the list stays as the PC last said */
                setError(errorText(e));
            }
        },
        [read],
    );

    return { answers, error, forget };
}
