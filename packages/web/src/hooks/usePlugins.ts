import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import {
    PluginPreviewSchema,
    PluginsResponseSchema,
    type FileGrant,
    type PluginFeature,
    type PluginPreview,
    type PluginsResponse,
    guard,
} from '@gameslate/sdk';

/*
 * The cog's view of the daemon's plugins: what's installed, the feature switches, and the
 * extraction job. Polled while the cog is open (quickly while a job runs); changes are posted to
 * the daemon. Opening the cog also asks the daemon to check plugins added by URL for updates.
 */

const PreviewResponseSchema = z.object({ preview: PluginPreviewSchema });

/** Said after a change this page made, so every reader of the PC's plugins here reads again now
 * (a Not now on the pop-up is a button on the Map a moment later), not at its next poll. */
export const CHANGED = 'gameslate:plugins-changed';

const JOB_POLL_MS = 1000;
const IDLE_POLL_MS = 5000;

export interface PluginsApi {
    data: PluginsResponse | null;
    /** the last request's problem, shown to the player */
    error: string | null;
    setFeature: (pluginId: string, feature: PluginFeature, on: boolean) => Promise<void>;
    /** turns a plugin's map building on; throws the daemon's reason (the build question's press
     * stops at it, FIRSTRUN-10) */
    enableMaps: (pluginId: string) => Promise<void>;
    /** the player's Not now (true) or Ask again (false) to the first-run build question for a
     * game: the PC keeps it and every screen reads it in `data`; throws the PC's reason */
    buildAnswer: (gameId: string, pluginId: string, declined: boolean) => Promise<void>;
    /** throws the daemon's reason, for the row that was tapped */
    startJob: (gameId: string, folder: string) => Promise<void>;
    cancelJob: () => Promise<void>;
    /** blocks or allows reading a game (SETTINGS-73) */
    blockGame: (gameId: string, blocked: boolean) => Promise<void>;
    /** blocks or allows building maps from a folder (SETTINGS-76) */
    blockFolder: (folder: string, blocked: boolean) => Promise<void>;
    /** what a URL holds, for the player to confirm; throws the daemon's reason */
    preview: (url: string) => Promise<PluginPreview>;
    /** throws the daemon's reason */
    install: (url: string, sha256: string) => Promise<void>;
    /** installs a known plugin of the core's index, or its newer pin (its zip's sha256) */
    installKnown: (pluginId: string, sha256: string) => Promise<void>;
    /** installs the pending update the player saw (its zip's sha256) */
    update: (pluginId: string, sha256: string) => Promise<void>;
    rollback: (pluginId: string) => Promise<void>;
    remove: (pluginId: string) => Promise<void>;
    setHidden: (pluginId: string, hidden: boolean) => Promise<void>;
    setAutoUpdate: (pluginId: string, on: boolean) => Promise<void>;
    /** the player's yes to the files shown (FILES-08); throws the daemon's reason */
    /** `gameId`: the game whose "agree to the files again" this answers (SETTINGS-292, 415) */
    acceptFiles: (pluginId: string, grants: readonly FileGrant[], gameId?: string) => Promise<void>;
    /** the player's yes or no to the folder the PC found a game running from (GAMEDIR-08);
     * throws the daemon's reason */
    answerFolder: (gameId: string, id: string, use: boolean) => Promise<void>;
    /** what the PC says now, read afresh (the build question's press needs the name of the folder
     * it just agreed to, FIRSTRUN-91); throws the daemon's reason */
    listPlugins: () => Promise<PluginsResponse>;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function readError(resp: Response): Promise<string> {
    const body: unknown = await resp.json().catch(() => null);
    const message =
        typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : '';
    return message || `HTTP ${resp.status}`;
}

/** Passes a response that is ok; throws the daemon's reason for one that isn't. */
async function okOrThrow(resp: Response): Promise<void> {
    const failure = resp.ok ? '' : await readError(resp);
    guard(resp.ok, () => failure);
}

/** What the PC says of its plugins now; throws the daemon's reason. */
async function readPlugins(): Promise<PluginsResponse> {
    const resp = await fetch('/api/plugins', { cache: 'no-store' });
    await okOrThrow(resp);
    return PluginsResponseSchema.parse(await resp.json());
}

/* the switches posted to the daemon: a plugin's auto-update, a game's and a folder's block
 * (SETTINGS-73, 76) */
const switches = (post: (url: string, body: object) => Promise<void>) => ({
    setAutoUpdate: (pluginId: string, on: boolean) =>
        post('/api/plugins/auto-update', { pluginId, on }),
    blockGame: (gameId: string, blocked: boolean) =>
        post('/api/plugins/block-game', { gameId, blocked }),
    blockFolder: (folder: string, blocked: boolean) =>
        post('/api/plugins/block-folder', { folder, blocked }),
});

/* the requests whose refusal is thrown to whoever pressed: a build's start (the row tapped), the
 * folder answer, and the build question's turning map building on (FIRSTRUN-10) */
const throwing = (send: (url: string, body: object) => Promise<void>) => ({
    enableMaps: (pluginId: string) =>
        send('/api/plugins/feature', { pluginId, feature: 'assets', on: true }),
    startJob: (gameId: string, folder: string) => send('/api/jobs/start', { gameId, folder }),
    buildAnswer: (gameId: string, pluginId: string, declined: boolean) =>
        send('/api/build-question', { gameId, pluginId, declined }),
    answerFolder: (gameId: string, id: string, use: boolean) =>
        send('/api/plugins/game-folder', { gameId, id, use }),
});

const announceChange = (): void => {
    /* a plain event cannot be cancelled, so it is always delivered */
    guard(window.dispatchEvent(new Event(CHANGED)), 'the change event was cancelled');
};

/* reads again when another reader of the PC's plugins on this page made a change */
function useReadOnChange(open: boolean, refresh: () => Promise<void>): void {
    useEffect(() => {
        if (!open) return undefined;
        /* a failed read is the poll's to say; this only hurries it */
        const again = () => {
            refresh().catch(() => undefined);
        };
        window.addEventListener(CHANGED, again);
        return () => window.removeEventListener(CHANGED, again);
    }, [open, refresh]);
}

const nothing = (): void => undefined;

/* the body of a files answer: the game's id only when it is for one game (SETTINGS-292) */
const filesAnswer = (pluginId: string, grants: readonly FileGrant[], gameId?: string) => ({
    pluginId,
    grants,
    ...(gameId === undefined ? {} : { gameId }),
});

/** The cog's plugins; `open` polls them, and `mayChange` (the PC or a paired device,
 * PAIRING-16) re-reads every manifest URL when the cog opens, which only they may ask for. */
export function usePlugins(open: boolean, mayChange: boolean, idleMs = IDLE_POLL_MS): PluginsApi {
    const [data, setData] = useState<PluginsResponse | null>(null);
    /* a failed poll clears with the next good one; a failed action stays until the next action */
    const [pollError, setPollError] = useState<string | null>(null);
    const [actionError, setError] = useState<string | null>(null);

    const refresh = useCallback(async () => {
        setData(await readPlugins());
    }, []);

    useReadOnChange(open, refresh);

    const running = data?.job?.state === 'running';
    useEffect(() => {
        if (!open) return;
        let stopped = false;
        const tick = () =>
            refresh().then(
                () => !stopped && setPollError(null),
                (e: unknown) => !stopped && setPollError(errorText(e)),
            );
        void tick();
        const timer = window.setInterval(() => void tick(), running ? JOB_POLL_MS : idleMs);
        return () => {
            stopped = true;
            window.clearInterval(timer);
        };
    }, [open, running, idleMs, refresh]);

    /* the response body; throws the daemon's reason, or the network's */
    const request = useCallback(
        async (url: string, body: object): Promise<unknown> => {
            const headers = { 'Content-Type': 'application/json' };
            try {
                const resp = await fetch(url, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify(body),
                });
                await okOrThrow(resp);
                const result: unknown = await resp.json();
                return result;
            } finally {
                await refresh().then(announceChange, (e: unknown) => setPollError(errorText(e)));
            }
        },
        [refresh],
    );
    /* a switch or button: its problem is shown as the section's error */
    const post = useCallback(
        async (url: string, body: object) => {
            try {
                await request(url, body);
                setError(null);
            } catch (e) {
                /* Recovered: the failure is shown as the section's error (setError); the poll's refresh shows what the PC holds. */
                setError(errorText(e));
            }
        },
        [request],
    );

    /* a request whose refusal is thrown to the row that was tapped */
    const send = (url: string, body: object) => request(url, body).then(() => undefined);

    useEffect(() => {
        if (open && mayChange) void post('/api/plugins/check', {});
    }, [open, mayChange, post]);

    return {
        data,
        error: actionError ?? pollError,
        setFeature: (pluginId, feature, on) =>
            post('/api/plugins/feature', { pluginId, feature, on }),
        ...throwing(send),
        listPlugins: readPlugins,
        cancelJob: () => post('/api/jobs/cancel', {}),
        ...switches(post),
        preview: async url =>
            PreviewResponseSchema.parse(await request('/api/plugins/preview', { url })).preview,
        install: (url, sha256) => send('/api/plugins/install', { url, sha256 }),
        installKnown: (pluginId, sha256) =>
            send('/api/plugins/install-known', { pluginId, sha256 }),
        update: (pluginId, sha256) => post('/api/plugins/update', { pluginId, sha256 }),
        rollback: pluginId => post('/api/plugins/rollback', { pluginId }),
        remove: pluginId => post('/api/plugins/remove', { pluginId }),
        setHidden: (pluginId, hidden) => post('/api/plugins/hide', { pluginId, hidden }),
        acceptFiles: (pluginId, grants, gameId) =>
            request('/api/plugins/files', filesAnswer(pluginId, grants, gameId)).then(nothing),
    };
}
