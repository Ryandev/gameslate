import { useCallback, useEffect, useState } from 'react';
import { PluginsResponseSchema, type PluginFeature, type PluginsResponse } from '@gameslate/sdk';

/*
 * The cog's view of the daemon's plugins: what's installed, the feature switches, and the
 * extraction job. Polled while the cog is open (quickly while a job runs); changes go to the
 * daemon with the pairing token.
 */

const JOB_POLL_MS = 1000;
const IDLE_POLL_MS = 5000;

export interface PluginsApi {
    data: PluginsResponse | null;
    /** the last request's problem, shown to the player */
    error: string | null;
    setFeature: (pluginId: string, feature: PluginFeature, on: boolean) => Promise<void>;
    startJob: (gameId: string, folder: string) => Promise<void>;
    cancelJob: () => Promise<void>;
}

async function readError(resp: Response): Promise<string> {
    const body: unknown = await resp.json().catch(() => null);
    const message =
        typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : '';
    return message || `HTTP ${resp.status}`;
}

export function usePlugins(open: boolean, pairingToken: string): PluginsApi {
    const [data, setData] = useState<PluginsResponse | null>(null);
    const [error, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        const resp = await fetch('/api/plugins', { cache: 'no-store' });
        if (!resp.ok) throw new Error(await readError(resp));
        setData(PluginsResponseSchema.parse(await resp.json()));
    }, []);

    const running = data?.job?.state === 'running';
    useEffect(() => {
        if (!open) return;
        let stopped = false;
        const tick = () =>
            refresh().then(
                () => !stopped && setError(null),
                (e: unknown) => !stopped && setError(e instanceof Error ? e.message : String(e)),
            );
        void tick();
        const timer = window.setInterval(() => void tick(), running ? JOB_POLL_MS : IDLE_POLL_MS);
        return () => {
            stopped = true;
            window.clearInterval(timer);
        };
    }, [open, running, refresh]);

    const post = useCallback(
        async (url: string, body: object) => {
            const headers: Record<string, string> = { 'Content-Type': 'application/json' };
            if (pairingToken) headers['x-gameslate-token'] = pairingToken;
            const resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
            setError(resp.ok ? null : await readError(resp));
            await refresh().catch(() => {});
        },
        [pairingToken, refresh],
    );

    return {
        data,
        error,
        setFeature: (pluginId, feature, on) =>
            post('/api/plugins/feature', { pluginId, feature, on }),
        startJob: (gameId, folder) => post('/api/jobs/start', { gameId, folder }),
        cancelJob: () => post('/api/jobs/cancel', {}),
    };
}
