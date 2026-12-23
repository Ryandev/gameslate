import { useCallback, useEffect, useState } from 'react';
import { InstallOfferResponseSchema, guard, type InstallOffer } from '@gameslate/sdk';

/*
 * The offer to install a known plugin because a game it serves is running (docs/specs/settings.md,
 * SETTINGS-101): asked of the daemon every few seconds, only by a screen that may change plugins
 * (SETTINGS-124). Asking makes no request off the PC; only Install does.
 */

const OFFER_POLL_MS = 10_000;

export interface InstallOfferApi {
    offer: InstallOffer | null;
    /** silences the offer for its game until Settings opens (SETTINGS-101) */
    notNow: () => Promise<void>;
    /** installs the plugin the offer names, sending back the permissions the card showed; throws
     * the daemon's reason */
    install: () => Promise<void>;
}

async function post(url: string, body: object): Promise<void> {
    const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (resp.ok) return;
    const reply: unknown = await resp.json().catch(() => null);
    const said =
        typeof reply === 'object' && reply !== null && 'error' in reply ? String(reply.error) : '';
    guard(false, () => said || `HTTP ${resp.status}`);
}

export function useInstallOffer(mayChange: boolean): InstallOfferApi {
    const [offer, setOffer] = useState<InstallOffer | null>(null);
    const refresh = useCallback(async () => {
        const resp = await fetch('/api/plugins/offer', { cache: 'no-store' });
        guard(resp.ok, () => `HTTP ${resp.status}`);
        setOffer(InstallOfferResponseSchema.parse(await resp.json()).offer);
    }, []);
    useEffect(() => {
        if (!mayChange) {
            setOffer(null);
            return;
        }
        let stopped = false;
        const tick = () =>
            refresh().catch(() => {
                /* Recovered: the offer is a convenience; a poll that fails shows none, and the
                 * Known plugins list in Settings installs the same plugin */
                if (!stopped) setOffer(null);
            });
        /* the poll handles its own failure (above), so its promise has nothing to report */
        void tick();
        const timer = window.setInterval(
            /* the same poll, on a timer */
            () => void tick(),
            OFFER_POLL_MS,
        );
        return () => {
            stopped = true;
            window.clearInterval(timer);
        };
    }, [mayChange, refresh]);
    return {
        offer,
        notNow: async () => {
            if (!offer) return;
            await post('/api/plugins/offer/not-now', {
                pluginId: offer.plugin.id,
                gameId: offer.game.id,
            });
            setOffer(null);
            await refresh();
        },
        install: async () => {
            if (!offer) return;
            const { plugin } = offer;
            await post('/api/plugins/install-known', {
                pluginId: plugin.id,
                sha256: plugin.sha256,
                wants: plugin.permissions.map(p => p.key),
            });
            setOffer(null);
        },
    };
}
