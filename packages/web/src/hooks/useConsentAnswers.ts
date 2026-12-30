import { useCallback, useEffect, useRef, useState } from 'react';
import { guard } from '@mabelguide/sdk';
import { ConsentAnswersSchema, type ConsentAnswers } from '../session/consent-messages.js';

/*
 * What the player answered when a plugin first asked to read a game, as Settings lists it
 * (docs/specs/settings.md, SETTINGS-119): read from the PC while the screen may change settings,
 * and forgotten one at a time. Forgetting makes the PC ask again at the next attach.
 */

const POLL_MS = 5000;

export interface ConsentAnswersApi {
    answers: ConsentAnswers['answers'] | null;
    /** why no answer can be trusted (the answers file is damaged), in the PC's words, or null */
    problem: string | null;
    /** the last read's or forget's problem, shown to the player: a failed Forget stays until the
     * next one, as a failed poll does not wipe it */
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
    const [list, setList] = useState<ConsentAnswers | null>(null);
    const [pollError, setPollError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    /* a read that began before the latest forget may hold the row forgotten since: it is dropped */
    const forgets = useRef(0);

    const read = useCallback(async () => {
        const began = forgets.current;
        const resp = await fetch('/api/plugins/answers', { cache: 'no-store' });
        const why = resp.ok ? '' : await reasonOf(resp);
        guard(resp.ok, () => why);
        const next = ConsentAnswersSchema.parse(await resp.json());
        if (began === forgets.current) setList(next);
    }, []);

    useEffect(() => {
        if (!active) return;
        let stopped = false;
        const tick = () =>
            read().then(
                () => !stopped && setPollError(null),
                (e: unknown) => !stopped && setPollError(errorText(e)),
            );
        /* the first read of this poll: tick() handles its own failure (pollError), so it has no result to keep */
        void tick();
        const timer = window.setInterval(() => void tick(), POLL_MS);
        return () => {
            stopped = true;
            window.clearInterval(timer);
        };
    }, [active, read]);

    const forget = useCallback(
        async (pluginId: string, gameId: string) => {
            forgets.current += 1;
            try {
                const resp = await fetch('/api/plugins/consent-forget', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ pluginId, gameId }),
                });
                const why = resp.ok ? '' : await reasonOf(resp);
                guard(resp.ok, () => why);
                setActionError(null);
            } catch (e) {
                /* Recovered: the player is told why it wasn't forgotten (actionError), and the list below is read again */
                setActionError(errorText(e));
            } finally {
                /* what the PC holds now, forgotten or not */
                await read().catch((e: unknown) => setPollError(errorText(e)));
            }
        },
        [read],
    );

    return {
        answers: list?.answers ?? null,
        problem: list?.problem ?? null,
        error: actionError ?? pollError,
        forget,
    };
}
