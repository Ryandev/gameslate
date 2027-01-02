import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { polledRead } from './pagePoller.js';
import { refusals, useLatestRefusal } from './refusals.js';
import { readSignal } from './readTimeout.js';
import {
    PluginPreviewSchema,
    PluginsResponseSchema,
    Sha256Schema,
    type FileGrant,
    type PluginPreview,
    type PluginsResponse,
    guard,
} from '@mabelguide/sdk';

/*
 * The cog's view of the daemon's plugins: what's installed, the feature switches, and the
 * extraction job. Polled while the cog is open (quickly while a job runs); changes are posted to
 * the daemon. Opening the cog also asks the daemon to check plugins added by URL for updates.
 */

/* an address as the PC writes it: one unbroken run of plain characters, so none can turn the text
 * round, break the line or hide a part */
const PlainAddressSchema = z.string().regex(/^https:\/\/[!-~]+$/, 'not a plain https address');

const PreviewResponseSchema = z.object({
    preview: PluginPreviewSchema.extend({ url: PlainAddressSchema }),
    fetches: z.object({
        replacesUrl: PlainAddressSchema.nullable(),
        replacesNoAddress: z.enum(['built-in', 'unknown']).nullable(),
    }),
    shown: Sha256Schema,
});

/** Where the copy a plugin takes the place of came from: another address, or none that Mabel has. */
export type ReplacedFrom = { url: string } | 'built-in' | 'unknown';

/** What an address holds, where the copy it replaces came from when that changes (PLUGINS-104), and
 * the hash of it all that Install sends back (PLUGINS-112). */
export type PreviewToAdd = PluginPreview & { cameFrom: ReplacedFrom | null; shown: string };

/** Said after a change this page made, so every reader of the PC's plugins here reads again now
 * (a Not now on the pop-up is a button on the Map a moment later), not at its next poll. */
export const CHANGED = 'mabel:plugins-changed';

const JOB_POLL_MS = 1000;
export const IDLE_POLL_MS = 5000;

export interface PluginsApi {
    data: PluginsResponse | null;
    /** the last request's problem, shown to the player */
    error: string | null;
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
    /** whether an answer is being saved for the control `key` names (`game:<id>`, `folder:<name>`,
     * `feature:<plugin>:<feature>`): it says "Saving…" and waits (SETTINGS-645) */
    isSaving: (key: string) => boolean;
    /** what a URL holds, for the player to confirm; throws the daemon's reason */
    preview: (url: string) => Promise<PreviewToAdd>;
    /** throws the daemon's reason */
    install: (url: string, shown: string) => Promise<void>;
    /** installs a known plugin of the core's index, or its newer pin (its zip's sha256); for a pin,
     * `fileKeys` are the keys of the file lines its card listed: the yes covers those (FILES-48) */
    installKnown: (pluginId: string, sha256: string, fileKeys?: string[]) => Promise<void>;
    /** installs the pending update the player saw (its `shown`), allowing the file lines its
     * card listed (`fileKeys`) and no other (FILES-48) */
    update: (pluginId: string, shown: string, fileKeys?: string[]) => Promise<void>;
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
/* what names a control that has no saving key: its url and the plugin it is for, never the value
 * it sets or the build it names, so the opposite press succeeding clears its refusal (SETTINGS-680) */
const controlOf = (url: string, body: object): string =>
    'pluginId' in body ? `${url} ${String(body.pluginId)}` : `${url} ${JSON.stringify(body)}`;

const switches = (post: (url: string, body: object, saving?: string) => Promise<void>) => ({
    setAutoUpdate: (pluginId: string, on: boolean) =>
        post('/api/plugins/auto-update', { pluginId, on }),
    blockGame: (gameId: string, blocked: boolean) =>
        post('/api/plugins/block-game', { gameId, blocked }, `game:${gameId}`),
    blockFolder: (folder: string, blocked: boolean) =>
        post('/api/plugins/block-folder', { folder, blocked }, `folder:${folder}`),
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

async function fetchPlugins(): Promise<PluginsResponse> {
    const resp = await fetch('/api/plugins', { cache: 'no-store', signal: readSignal() });
    await okOrThrow(resp);
    return PluginsResponseSchema.parse(await resp.json());
}

/* The one read of the PC's plugins this page has going (SETTINGS-640): every reader on the page
 * shares it, so a slow PC is asked once, not once for each. */
const plugins = polledRead(fetchPlugins);

/* a change in a request's own body is small, so it may outlive the page (SETTINGS-646); one past
 * the browser's limit for that is sent as it is */
const KEEPALIVE_LIMIT_BYTES = 60_000;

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

/* the refusals this page was given, by the control that was refused (SETTINGS-680) */
export const pluginRefusals = refusals();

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
    const actionError = useLatestRefusal(pluginRefusals);

    /* after a change: reads once more than the read going */
    const refresh = useCallback(async () => {
        setData(await plugins.fresh());
    }, []);

    useReadOnChange(open, refresh);

    const running = data?.job?.state === 'running';
    useEffect(() => {
        if (!open) return undefined;
        let stopped = false;
        /* the page's one poller says each answer, and its failure, here (SETTINGS-647) */
        const stop = plugins.subscribe(
            () => (running ? JOB_POLL_MS : idleMs),
            answer => {
                if (stopped) return;
                if (answer.ok) {
                    setData(answer.value);
                    setPollError(null);
                } else setPollError(errorText(answer.error));
            },
        );
        return () => {
            stopped = true;
            stop();
        };
    }, [open, running, idleMs]);

    /* the answers being saved, by the key of the control that sent each (SETTINGS-645) */
    const [saving, setSaving] = useState<ReadonlyMap<string, number>>(new Map());
    const isSaving = useCallback((key: string) => (saving.get(key) ?? 0) > 0, [saving]);
    const savingFor = useCallback(async (key: string | undefined, work: () => Promise<void>) => {
        if (key === undefined) return work();
        const bump = (by: number) =>
            setSaving(m => new Map(m).set(key, Math.max(0, (m.get(key) ?? 0) + by)));
        bump(1);
        try {
            return await work();
        } finally {
            bump(-1);
        }
    }, []);

    /* the response body; throws the daemon's reason, or the network's */
    const request = useCallback(
        async (url: string, body: object): Promise<unknown> => {
            const headers = { 'Content-Type': 'application/json' };
            try {
                const payload = JSON.stringify(body);
                const resp = await fetch(url, {
                    method: 'POST',
                    headers,
                    body: payload,
                    keepalive: new TextEncoder().encode(payload).length < KEEPALIVE_LIMIT_BYTES,
                });
                await okOrThrow(resp);
                const result: unknown = await resp.json();
                return result;
            } finally {
                /* the list is read again behind the answer: the press settles with the POST's own
                 * answer or reason, never when the read comes (SETTINGS-648); a failed read is said */
                void refresh().then(announceChange, (e: unknown) => setPollError(errorText(e)));
            }
        },
        [refresh],
    );
    /* a switch or button: its problem is shown as the section's error */
    const post = useCallback(
        (url: string, body: object, key?: string) =>
            savingFor(key, async () => {
                const control = key ?? controlOf(url, body);
                try {
                    await request(url, body);
                    pluginRefusals.succeed(control);
                } catch (e) {
                    /* Recovered: the failure is kept as the section's error, by its control (pluginRefusals); the poll's refresh shows what the PC holds. */
                    pluginRefusals.refuse(control, errorText(e));
                }
            }),
        [request, savingFor],
    );

    /* a request whose refusal is thrown to the row that was tapped */
    const send = (url: string, body: object) => request(url, body).then(() => undefined);

    useEffect(() => {
        if (open && mayChange) void post('/api/plugins/check', {});
    }, [open, mayChange, post]);

    return {
        data,
        error: actionError ?? pollError,
        isSaving,
        ...throwing(send),
        listPlugins: readPlugins,
        cancelJob: () => post('/api/jobs/cancel', {}),
        ...switches(post),
        preview: async url => {
            const answer = await request('/api/plugins/preview', { url });
            const { preview, fetches, shown } = PreviewResponseSchema.parse(answer);
            const { replacesUrl, replacesNoAddress } = fetches;
            const cameFrom = replacesUrl === null ? replacesNoAddress : { url: replacesUrl };
            return { ...preview, cameFrom, shown };
        },
        install: (url, shown) => send('/api/plugins/install', { url, shown }),
        installKnown: (pluginId, sha256, fileKeys) =>
            send('/api/plugins/install-known', { pluginId, sha256, fileKeys }),
        update: (pluginId, shown, fileKeys) =>
            post('/api/plugins/update', { pluginId, shown, fileKeys }),
        remove: pluginId => post('/api/plugins/remove', { pluginId }),
        setHidden: (pluginId, hidden) => post('/api/plugins/hide', { pluginId, hidden }),
        acceptFiles: (pluginId, grants, gameId) =>
            request('/api/plugins/files', filesAnswer(pluginId, grants, gameId)).then(nothing),
    };
}
