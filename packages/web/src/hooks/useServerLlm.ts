import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type { ServerLlmStatus } from '@gameslate/sdk';
import { ServerLlmStatusSchema } from '@gameslate/sdk';
import type { ConnStatus } from '../session/liveMessages.js';

/* /healthz and /api/llm/quota both report the daemon's Claude proxy status */
const StatusResponseSchema = z.object({ serverLlm: ServerLlmStatusSchema.optional() });

/** The daemon's Claude proxy: availability, account and quota. */
export function useServerLlm() {
    const [serverLlm, setServerLlm] = useState<ServerLlmStatus>({ available: false });
    return { serverLlm, setServerLlm };
}

interface QuotaRefreshOptions {
    serverLlm: ServerLlmStatus;
    setServerLlm: (status: ServerLlmStatus) => void;
    pairingToken: string;
    connStatus: ConnStatus;
    settingsOpen: boolean;
}

/**
 * Keeps the quota fresh where it's shown: whenever Settings opens, and once after connecting if
 * the proxy is available but its quota is still unknown. A failed check keeps the last status.
 */
export function useServerQuotaRefresh(opts: QuotaRefreshOptions): void {
    const { serverLlm, setServerLlm, connStatus, settingsOpen } = opts;
    /* read at fetch time, so editing the token or a quota update doesn't trigger a check */
    const tokenRef = useRef(opts.pairingToken);
    tokenRef.current = opts.pairingToken;
    const quotaRef = useRef(serverLlm.quota);
    quotaRef.current = serverLlm.quota;

    const refreshQuota = useCallback(() => {
        const headers: Record<string, string> = {};
        if (tokenRef.current) headers['x-gameslate-token'] = tokenRef.current;
        fetch('/api/llm/quota', { headers })
            .then(r => (r.ok ? r.json() : null))
            .then((data: unknown) => {
                const parsed = StatusResponseSchema.safeParse(data);
                if (parsed.success && parsed.data.serverLlm) setServerLlm(parsed.data.serverLlm);
            })
            .catch(() => undefined /* offline: the panel keeps showing the last known status */);
    }, [setServerLlm]);

    useEffect(() => {
        if (settingsOpen) refreshQuota();
    }, [settingsOpen, refreshQuota]);

    useEffect(() => {
        const quota = quotaRef.current;
        if (
            connStatus === 'live' &&
            serverLlm.available &&
            (!quota || quota.status === 'unknown')
        ) {
            refreshQuota();
        }
    }, [connStatus, serverLlm.available, refreshQuota]);
}
