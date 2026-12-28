/* Settings → Updates, in the tester's build only (docs/specs/updates.md, UPDATES-08..19): the
 * switch, the versions the PC and this page run, the last check, and Check now, Install now and
 * the yes to new plugin permissions. The release notes are plain text. */
import { useCallback, useEffect, useState } from 'react';
import type { z } from 'zod';
import {
    UpdatesResponseSchema,
    guard,
    type EmptyBodySchema,
    type PluginAsk,
    type UpdateAcceptBodySchema,
    type UpdateStatus,
    type UpdateSwitchBodySchema,
    type UpdaterView,
    type UpdatesResponse,
} from '@gameslate/sdk';
import { isWarning, statusWords, updatesUsable } from '../connection/updates.js';
import { CORE_VERSION } from '../connection/version.js';
import { OptionToggle } from './PanelChrome.js';
import { UNPAIRED_NOTE } from './PairingSection.js';

export type UpdateAction =
    | { route: 'switch'; body: z.infer<typeof UpdateSwitchBodySchema> }
    | { route: 'check' | 'install'; body: z.infer<typeof EmptyBodySchema> }
    | { route: 'accept'; body: z.infer<typeof UpdateAcceptBodySchema> };

/* while a check runs, the PC is asked again this often */
const CHECKING_POLL_MS = 2000;
export const UNREACHED = "The PC's update status couldn't be read.";

/** The PC's updater, null until it answers; `act` sends a change and takes the answer. */
export function useUpdates(enabled = true): {
    data: UpdatesResponse | null;
    error: string | null;
    act: (action: UpdateAction) => void;
} {
    const [data, setData] = useState<UpdatesResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const take = useCallback(async (r: Response) => {
        guard(r.ok, `HTTP ${r.status}`);
        setData(UpdatesResponseSchema.parse(await r.json()));
        setError(null);
    }, []);
    const fail = useCallback((e: unknown) => {
        console.warn('[updates]', e);
        setError(UNREACHED);
    }, []);
    const checking = data?.updater === true && data.status.kind === 'checking';
    useEffect(() => {
        if (!enabled) return undefined;
        let stopped = false;
        const read = () =>
            fetch('/api/updates', { cache: 'no-store' })
                .then(r => (stopped ? undefined : take(r)))
                .catch((e: unknown) => {
                    if (!stopped) fail(e);
                });
        void read();
        const timer = checking ? setInterval(() => void read(), CHECKING_POLL_MS) : undefined;
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [enabled, checking, take, fail]);
    const act = useCallback(
        (action: UpdateAction) => {
            void fetch(`/api/updates/${action.route}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(action.body),
            })
                .then(take)
                .catch(fail);
        },
        [take, fail],
    );
    return { data, error, act };
}

const when = (ms: number) =>
    new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The card's body while the PC hasn't answered: the reason, not a hidden card (fail loud). */
export function UpdatesUnread(props: { error: string }) {
    return (
        <div className="settings-section updates-section">
            <p className="settings-plate update-warning">{props.error}</p>
        </div>
    );
}

export function UpdatesSection(props: {
    view: UpdaterView;
    error: string | null;
    act: (action: UpdateAction) => void;
    /** the PC or a paired device (PAIRING-16); undefined while the PC hasn't said */
    mayChange: boolean | undefined;
}) {
    const { view, act } = props;
    const mayChange = props.mayChange === true;
    const status = view.status;
    const usable = updatesUsable(status);
    const staged = view.staged;
    const stagedLine = staged && status.kind !== 'ready' && status.kind !== 'install-failed';
    /* the notes of what the status names, else of the build waiting (UPDATES-08) */
    const notes = 'notes' in status ? status : stagedLine ? staged : null;
    return (
        <div className="settings-section updates-section">
            {props.mayChange === false && <p className="plugin-job-note">{UNPAIRED_NOTE}</p>}
            {usable && (
                <OptionToggle
                    label="Check for updates and install them"
                    disabled={!mayChange}
                    checked={view.on}
                    onToggle={() => act({ route: 'switch', body: { on: !view.on } })}
                />
            )}
            {/* text sits on a dark plate, never on the gold page */}
            <div className="settings-plate update-lines">
                <p>
                    This PC runs GameSlate {view.installed}; this page runs {CORE_VERSION}.
                </p>
                <p className={isWarning(status) ? 'update-warning' : undefined}>
                    {statusWords(status)}
                </p>
                {stagedLine && (
                    <p>GameSlate {staged.version} is ready and installs at the next start.</p>
                )}
                {props.error && <p className="update-warning">{props.error}</p>}
                {status.kind !== 'state-unreadable' && (
                    <p className="update-last">
                        {view.lastCheckAt === null
                            ? 'Never checked.'
                            : `Last checked ${when(view.lastCheckAt)}.`}
                    </p>
                )}
            </div>
            <AsksAndNotes status={status} notes={notes} />
            {usable && mayChange && <UpdateButtons status={status} act={act} />}
        </div>
    );
}

/* what the release's plugins ask for, and what changed, on their own plate */
function AsksAndNotes(props: {
    status: UpdateStatus;
    notes: { version: string; notes: string } | null;
}) {
    const { status, notes } = props;
    if (status.kind !== 'needs-yes' && !notes) return null;
    return (
        <div className="settings-plate update-lines">
            {status.kind === 'needs-yes' && <PluginAsks plugins={status.plugins} />}
            {notes && (
                <div className="update-notes">
                    <span>What changed in {notes.version}</span>
                    {/* plain text from the signed release, never markup (UPDATES-19) */}
                    <p>{notes.notes}</p>
                </div>
            )}
        </div>
    );
}

/* each plugin that asks for more, and what it wants, in the core's words (UPDATES-14) */
function PluginAsks(props: { plugins: readonly PluginAsk[] }) {
    return (
        <ul className="update-asks">
            {props.plugins.map(p => (
                <li key={p.id}>
                    <span className="update-ask-name">{p.name}</span>
                    {p.wants.length === 0 ? (
                        <span>A new plugin</span>
                    ) : (
                        <ul>
                            {p.wants.map(w => (
                                <li key={w}>{w}</li>
                            ))}
                        </ul>
                    )}
                </li>
            ))}
        </ul>
    );
}

function UpdateButtons(props: { status: UpdateStatus; act: (action: UpdateAction) => void }) {
    const { status, act } = props;
    if (status.kind === 'needs-yes')
        return (
            <div className="qr-actions-row">
                <button
                    type="button"
                    className="tool-btn"
                    onClick={() =>
                        act({ route: 'accept', body: { manifestSha256: status.manifestSha256 } })
                    }
                >
                    Allow and install
                </button>
            </div>
        );
    const busy = status.kind === 'checking';
    return (
        <div className="qr-actions-row">
            <button
                type="button"
                className="tool-btn"
                disabled={busy}
                onClick={() => act({ route: 'check', body: {} })}
            >
                Check now
            </button>
            <button
                type="button"
                className="tool-btn"
                disabled={busy}
                onClick={() => act({ route: 'install', body: {} })}
            >
                Install now
            </button>
        </div>
    );
}
