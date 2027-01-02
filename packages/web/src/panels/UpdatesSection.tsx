/* Settings → Updates (docs/specs/updates.md, UPDATES-40 to 47): one switch, Mabel's part, the plugins' part,
 * when it last looked and Check now. The release notes are plain text. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import {
    UpdatesResponseSchema,
    guard,
    type EmptyBodySchema,
    type PluginAsk,
    type PluginView,
    type UpdateAcceptBodySchema,
    type UpdateSwitchBodySchema,
    type UpdatesResponse,
} from '@mabelguide/sdk';
import { usePcOs } from '../hooks/usePcOs.js';
import { CORE_VERSION } from '../connection/version.js';
import { mabelPart, installLineOf, type Sentence } from '../connection/updates-mabel.js';
import { pluginsPart } from '../connection/updates-plugins.js';
import { hashOfPluginPlace } from '../settings/plugin-hash.js';
import { CopyButton } from './CopyButton.js';
import { OptionToggle } from './PanelChrome.js';
import { InstalledRow } from './PluginRows.js';
import { UNPAIRED_NOTE } from './pairing-notes.js';

export type UpdateAction =
    | { route: 'switch'; body: z.infer<typeof UpdateSwitchBodySchema> }
    | { route: 'install'; body: z.infer<typeof EmptyBodySchema> }
    /* `press` names this press, so the page can tell when its own request has settled (UPDATES-49) */
    | { route: 'check'; body: z.infer<typeof EmptyBodySchema>; press: number }
    | { route: 'accept'; body: z.infer<typeof UpdateAcceptBodySchema> };

/* while a check runs or an update installs, the PC is asked again this often (UPDATES-46) */
export const UPDATES_POLL_MS = 2000;
/* and otherwise, with the page open, this often: a result written meanwhile comes without a reload */
export const UPDATES_IDLE_POLL_MS = 30_000;
/* while an update installs, Mabel is stopped and started: reads lost for this long are no news */
export const UPDATES_HOLD_MS = 10 * 60 * 1000;
export const UNREACHED = "Mabel's update status couldn't be read.";

const isRunning = (data: UpdatesResponse | null): boolean =>
    data !== null && data.updater && mabelPart(data).working;

const post = (action: UpdateAction) =>
    fetch(`/api/updates/${action.route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action.body),
    });

/** The PC's updater, null until it answers; `act` sends a change and takes the answer. An answer older
 * than one already taken is dropped, whichever request it belongs to, and so is a failure (UPDATES-46). */
export function useUpdates(enabled = true): {
    data: UpdatesResponse | null;
    error: string | null;
    act: (action: UpdateAction) => void;
    /** the Check now presses whose request has settled, answered or lost (UPDATES-49) */
    settledChecks: readonly number[];
} {
    const [data, setData] = useState<UpdatesResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [settledChecks, setSettledChecks] = useState<readonly number[]>([]);
    const issued = useRef(0);
    const taken = useRef(0);
    /* when the reads began to fail without one answered between, ms since the epoch */
    const failingSince = useRef<number | null>(null);
    const running = isRunning(data);
    const runningNow = useRef(running);
    runningNow.current = running;
    const take = useCallback(async (seq: number, r: Response) => {
        guard(r.ok, `HTTP ${r.status}`);
        const next = UpdatesResponseSchema.parse(await r.json());
        if (seq < taken.current) return;
        taken.current = seq;
        failingSince.current = null;
        setData(next);
        setError(null);
    }, []);
    const fail = useCallback((seq: number, e: unknown) => {
        console.warn('[updates]', e);
        /* a request older than an answer taken says nothing of the PC now */
        if (seq < taken.current) return;
        const now = Date.now();
        failingSince.current ??= now;
        /* while it installs, Mabel stops and starts again: that is not news for a while */
        if (runningNow.current && now - failingSince.current < UPDATES_HOLD_MS) return;
        setError(UNREACHED);
    }, []);
    useEffect(() => {
        if (!enabled) return undefined;
        let stopped = false;
        const read = () => {
            issued.current += 1;
            const seq = issued.current;
            return fetch('/api/updates', { cache: 'no-store' })
                .then(r => (stopped ? undefined : take(seq, r)))
                .catch((e: unknown) => {
                    if (!stopped) fail(seq, e);
                });
        };
        /* read() ends in its own catch, which says so (fail), so nothing is left to wait for */
        void read();
        const again = () => {
            /* read() ends in its own catch, which says so (fail) */
            void read();
        };
        /* the link returning, or the page waking: what came meanwhile is read at once */
        const onReturn = () => {
            if (document.visibilityState !== 'hidden') again();
        };
        const timer = setInterval(again, running ? UPDATES_POLL_MS : UPDATES_IDLE_POLL_MS);
        window.addEventListener('online', onReturn);
        document.addEventListener('visibilitychange', onReturn);
        return () => {
            stopped = true;
            clearInterval(timer);
            window.removeEventListener('online', onReturn);
            document.removeEventListener('visibilitychange', onReturn);
        };
    }, [enabled, running, take, fail]);
    const act = useCallback(
        (action: UpdateAction) => {
            issued.current += 1;
            const seq = issued.current;
            /* the chain ends in fail, which says so; a Check now whose request settles gives its button back,
             * answered, dropped as old, or lost (UPDATES-49) */
            void post(action)
                .then(r => take(seq, r))
                .catch((cause: unknown) => fail(seq, cause))
                .then(() => {
                    if (action.route === 'check') {
                        const { press } = action;
                        setSettledChecks(settled => [...settled, press]);
                    }
                });
        },
        [take, fail],
    );
    return { data, error, act, settledChecks };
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

const Lines = (props: { sentences: readonly Sentence[] }) => (
    <>
        {props.sentences.map(s => (
            <p key={s.text} className={s.warn ? 'update-warning' : undefined}>
                {s.text}
            </p>
        ))}
    </>
);

/* the switch as the PC says it: Mabel's own where it has one, else the plugins' */
function switchOf(data: UpdatesResponse): boolean | null {
    if (!data.updater) return data.plugins.on;
    return usesMabelsSwitch(data) ? data.on : data.plugins.on;
}

export const PLUGINS_SWITCH_UNREAD = "Whether plugins update by themselves can't be read.";
export const SWITCHES_DISAGREE =
    'Mabel and its plugins are set differently. This switch sets both.';

/* the switch as the PC says it, in Mabel's own where it has one */
const usesMabelsSwitch = (data: UpdatesResponse): boolean =>
    data.updater && data.status.kind !== 'no-key' && data.status.kind !== 'state-unreadable';

/* the one line for a switch the page cannot show whole: the plugins' unreadable, or not as Mabel's */
function switchNote(data: UpdatesResponse, on: boolean | null): string | null {
    if (on === null || data.plugins.on === null) return PLUGINS_SWITCH_UNREAD;
    if (usesMabelsSwitch(data) && data.updater && data.plugins.on !== data.on)
        return SWITCHES_DISAGREE;
    return null;
}

/* one number per press, across pages, so a settled request names the press it was sent for */
let lastPressId = 0;

/* Check now pressed: the answer can take up to 30 s, so the button and a line say it is being asked
 * until a look newer than the one shown is in, or this press's own request has settled (UPDATES-49) */
function useAskingCheck(
    lastCheckAt: number,
    isWorking: boolean,
    settledChecks: readonly number[],
): { saysChecking: boolean; isGrey: boolean; press: () => number } {
    const [pressed, setPressed] = useState<{ at: number; id: number } | null>(null);
    const isAsking =
        pressed !== null && pressed.at === lastCheckAt && !settledChecks.includes(pressed.id);
    return {
        /* a working updater says "Checking…" itself */
        saysChecking: isAsking && !isWorking,
        isGrey: isAsking || isWorking,
        press: () => {
            lastPressId += 1;
            setPressed({ at: lastCheckAt, id: lastPressId });
            return lastPressId;
        },
    };
}

export function UpdatesSection(props: {
    data: UpdatesResponse;
    error: string | null;
    act: (action: UpdateAction) => void;
    /** the Check now presses whose request has settled (UPDATES-49) */
    settledChecks: readonly number[];
    /** the PC or a paired device (PAIRING-16); undefined while the PC hasn't said */
    mayChange: boolean | undefined;
    /** the plugins the PC lists: their rows and counts (UPDATES-45) */
    plugins: readonly PluginView[] | undefined;
}) {
    const { data, act } = props;
    const mayChange = props.mayChange === true;
    const on = switchOf(data);
    const note = switchNote(data, on);
    const mabel = data.updater ? mabelPart(data) : null;
    const plugins = pluginsPart(data.plugins, on === true, props.plugins);
    const lastCheckAt = Math.max(
        data.updater ? (data.lastCheckAt ?? 0) : 0,
        data.plugins.lastCheckAt ?? 0,
    );
    const asking = useAskingCheck(lastCheckAt, mabel?.working === true, props.settledChecks);
    return (
        <div className="settings-section updates-section">
            {props.mayChange === false && <p className="plugin-job-note">{UNPAIRED_NOTE}</p>}
            <OptionToggle
                label="Keep Mabel up to date"
                disabled={!mayChange || on === null}
                checked={on === true}
                onToggle={() => act({ route: 'switch', body: { on: on !== true } })}
            />
            {/* text sits on a dark plate, never on the gold page */}
            <div className="settings-plate update-lines">
                {data.updater ? (
                    <MabelLines data={data} mayChange={mayChange} act={act} />
                ) : (
                    <NoUpdater />
                )}
                {note !== null && <p className="update-warning">{note}</p>}
                {plugins.shown && (
                    <>
                        <h3 className="update-heading">Plugins</h3>
                        <Lines sentences={plugins.sentences} />
                        <ul className="settings-list update-plugin-rows">
                            {plugins.rows.map(row => (
                                <InstalledRow
                                    key={row.plugin.id}
                                    plugin={row.plugin}
                                    playing={false}
                                    state={{ word: row.word, waiting: true }}
                                    onGo={place => {
                                        window.location.hash = hashOfPluginPlace(place);
                                    }}
                                />
                            ))}
                        </ul>
                    </>
                )}
                {asking.saysChecking && <p>Checking…</p>}
                {props.error && <p className="update-warning">{props.error}</p>}
                <LastChecked at={lastCheckAt} updater={data.updater} />
            </div>
            {mayChange && (
                <div className="qr-actions-row">
                    <button
                        type="button"
                        className="tool-btn"
                        disabled={asking.isGrey}
                        onClick={() => {
                            act({ route: 'check', body: {}, press: asking.press() });
                        }}
                    >
                        Check now
                    </button>
                </div>
            )}
        </div>
    );
}

function LastChecked(props: { at: number; updater: boolean }) {
    if (props.at > 0) return <p className="update-last">Last checked {when(props.at)}.</p>;
    /* with an updater its own sentence says "Not checked yet." */
    return props.updater ? null : <p className="update-last">Not checked yet.</p>;
}

/* without an updater of its own: the plugins alone, and on Linux the line that updates Mabel */
function NoUpdater() {
    const pc = usePcOs(true);
    if (pc?.pcOs !== 'other') return null;
    return (
        <>
            <p>Run the install line to update Mabel.</p>
            <CopyButton text={installLineOf(CORE_VERSION)} className="update-copy" />
        </>
    );
}

function MabelLines(props: {
    data: Extract<UpdatesResponse, { updater: true }>;
    mayChange: boolean;
    act: (action: UpdateAction) => void;
}) {
    const { data, act } = props;
    const part = mabelPart(data);
    const { primary } = part;
    return (
        <>
            <p>Mabel {data.installed}</p>
            <Lines sentences={part.sentences} />
            {part.asks.length > 0 && <PluginAsks plugins={part.asks} />}
            {part.notes && (
                <div className="update-notes">
                    <span>What's new in {part.notes.version}</span>
                    {/* plain text from the signed release, never markup (UPDATES-19) */}
                    <ul>
                        {part.notes.items.map(item => (
                            <li key={item}>{item}</li>
                        ))}
                    </ul>
                </div>
            )}
            {primary && props.mayChange && (
                <div className="update-primary">
                    <button
                        type="button"
                        className="tool-btn update-install"
                        disabled={primary.disabled}
                        onClick={() =>
                            act(
                                primary.route === 'accept' && primary.manifestSha256 !== undefined
                                    ? {
                                          route: 'accept',
                                          body: { manifestSha256: primary.manifestSha256 },
                                      }
                                    : { route: 'install', body: {} },
                            )
                        }
                    >
                        {primary.label}
                    </button>
                    {primary.beside && <span className="update-beside">{primary.beside}</span>}
                </div>
            )}
            {part.copyLine && <CopyButton text={part.copyLine} className="update-copy" />}
        </>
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
