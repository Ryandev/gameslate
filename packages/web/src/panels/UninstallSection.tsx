/* Settings → Danger zone → Uninstall GameSlate (docs/specs/uninstall.md, UNINSTALL-01..09,
 * SETTINGS-423 to 425): a row whose popup says what goes and what stays and asks once, then the
 * screens that follow, all drawn from what this page already holds: GameSlate stops answering
 * half-way through. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
    UninstallPostResponseSchema,
    UninstallResponseSchema,
    guard,
    type UninstallFailure,
    type UninstallPostResponse,
    type UninstallResponse,
    type UninstallView,
} from '@gameslate/sdk';
import { usePcOs } from '../hooks/usePcOs.js';
import { LinuxCommands } from './UninstallLinux.js';
import { OptionToggle } from './PanelChrome.js';
import { DangerRow } from './DangerRow.js';
import { SettingsPopup } from './SettingsPopup.js';

const ROW_TITLE = 'Uninstall GameSlate';

/* how often the page asks whether GameSlate still answers, and for how long (the uninstaller's
 * worst stop is about 27 s: docs/specs/uninstall.md) */
export const POLL_MS = 1000;
export const STILL_RUNNING_AFTER_MS = 60_000;
/* an ask GameSlate takes but doesn't answer in this long counts as no answer: a PC half-way
 * through stopping can hold a connection open */
export const ASK_TIMEOUT_MS = 5000;
/* asks in a row with no answer before GameSlate counts as stopped: one dropped ask on a loaded
 * PC isn't a stop */
const SILENT_ASKS = 2;

/* a page opened before GameSlate was updated can fail to read what the new one says: a reload cures it */
export const UNREAD =
    "The PC's uninstall details couldn't be read. Reload this page: it may be older than GameSlate.";
const ELSEWHERE =
    'Uninstall GameSlate on the PC itself: open GameSlate from its tray icon, then Settings → Danger zone → Uninstall GameSlate.';
const NOT_HERE = "Uninstalling from this page isn't offered on this computer yet.";
const APPS_LIST = "Windows' Settings → Apps → Installed apps → GameSlate";

const LOST_NOT_STARTED =
    "The PC's answer was lost, and it says no uninstall started: nothing was uninstalled.";
const ALREADY = `An uninstall was already started. If GameSlate is still here in a minute, uninstall it from ${APPS_LIST}.`;

const FAILURE_WORDS: Record<UninstallFailure, string> = {
    'not-found': `GameSlate's uninstaller isn't in its folder. Uninstall it from ${APPS_LIST}.`,
    refused: `Windows didn't let GameSlate start its uninstaller. Uninstall it from ${APPS_LIST}.`,
    failed: `GameSlate's uninstaller didn't start: GameSlate.log says why. Uninstall it from ${APPS_LIST}.`,
};

/** What the page asks the PC; `ping` resolves whether GameSlate answered at all, in time. */
export interface UninstallApi {
    post: (keepData: boolean) => Promise<UninstallPostResponse>;
    ping: () => Promise<boolean>;
    /** whether this run of GameSlate has started its uninstaller, or null with no answer: asked
     * when the POST's own answer was lost */
    started: () => Promise<boolean | null>;
    /** the monotonic clock the 60 s is kept on */
    now: () => number;
    /** this page's own storage in this browser: settings and the AI key (UNINSTALL-08) */
    clearStorage: () => void;
}

export const browserUninstallApi: UninstallApi = {
    post: async keepData => {
        const r = await fetch('/api/uninstall', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ keepData }),
        });
        return UninstallPostResponseSchema.parse(await r.json());
    },
    /* the cheapest answer GameSlate gives: it is stopping, and the uninstall view walks the
     * map builds */
    ping: () =>
        fetch('/healthz', {
            cache: 'no-store',
            signal: AbortSignal.timeout(ASK_TIMEOUT_MS),
        }).then(
            () => true,
            () => false,
        ),
    started: () =>
        fetch('/api/uninstall', { cache: 'no-store' })
            .then(async r => {
                if (!r.ok) return null;
                const view = UninstallResponseSchema.parse(await r.json());
                return view.here ? view.started : null;
            })
            .catch(() => null),
    now: () => performance.now(),
    clearStorage: () => {
        localStorage.clear();
        sessionStorage.clear();
    },
};

/** The PC's answer to GET /api/uninstall, null until it answers. */
export function useUninstall(): { data: UninstallResponse | null; error: string | null } {
    const [data, setData] = useState<UninstallResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let stopped = false;
        fetch('/api/uninstall', { cache: 'no-store' })
            .then(async r => {
                guard(r.ok, `HTTP ${r.status}`);
                const parsed = UninstallResponseSchema.parse(await r.json());
                if (!stopped) setData(parsed);
            })
            .catch((e: unknown) => {
                console.warn('[uninstall]', e);
                if (!stopped) setError(UNREAD);
            });
        return () => {
            stopped = true;
        };
    }, []);
    return { data, error };
}

export function formatBytes(bytes: number): string {
    const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
    let n = bytes;
    let i = 0;
    while (n >= 1024 && i < units.length - 1) {
        n /= 1024;
        i++;
    }
    return i === 0 ? `${n} bytes` : `${n.toFixed(n < 10 ? 1 : 0)} ${units[i]}`;
}

type Phase =
    | { kind: 'idle' }
    /* from here on the choice sent is carried, never the tickbox's current state */
    | { kind: 'sending'; keepData: boolean }
    | { kind: 'refused'; text: string }
    /* `since`: when the uninstaller started, on api.now */
    | { kind: 'stopping'; keepData: boolean; since: number; silent: number }
    | { kind: 'stopped'; keepData: boolean }
    | { kind: 'still-running' }
    /* this run of GameSlate started its uninstaller before this page loaded */
    | { kind: 'already' };

/** The Danger zone's Uninstall row, asking the PC when Settings opens. */
export function UninstallSection() {
    const { data, error } = useUninstall();
    const pc = usePcOs(true);
    return <UninstallBody view={data} error={error} pcOs={pc?.pcOs} />;
}

/* what a notice says where there is nothing to uninstall from here (SETTINGS-424) */
const WAITING = "The PC hasn't answered yet: try again in a moment.";
function noticeOf(view: UninstallResponse | null, error: string | null): string | null {
    if (view === null) return error ?? WAITING;
    if (!view.here) return ELSEWHERE;
    switch (view.install.kind) {
        case 'unsupported':
            return NOT_HERE;
        case 'unpacked':
            return `This GameSlate runs from an unpacked folder (${view.install.folder}): quit it from its tray icon and delete the folder. Your data is in ${view.dataFolders.join(', ')}: delete those too to remove it.`;
        case 'installer':
            return null;
    }
}

/* SETTINGS-770: the PC's own browser, a GameSlate the page can't uninstall, on a PC that says it
 * is not Windows */
const showsCommands = (view: UninstallResponse | null, pcOs: string | undefined): boolean =>
    pcOs === 'other' && view?.here === true && view.install.kind === 'unsupported';

/** The row and, once tapped, its popup: a notice, or the question (SETTINGS-423 to 425). */
export function UninstallBody(props: {
    view: UninstallResponse | null;
    error: string | null;
    api?: UninstallApi;
    /** what the PC says it is: only 'other' shows the commands (SETTINGS-770) */
    pcOs?: 'windows' | 'other' | undefined;
}) {
    const { view } = props;
    const [open, setOpen] = useState(false);
    if (view?.here && view.install.kind === 'installer')
        return (
            <InstalledUninstall
                view={view}
                folder={view.install.folder}
                api={props.api ?? browserUninstallApi}
            />
        );
    return (
        <>
            <DangerRow title={ROW_TITLE} onOpen={() => setOpen(true)} />
            {open && (
                <SettingsPopup
                    kind="notice"
                    title={ROW_TITLE}
                    says={noticeOf(view, props.error) ?? WAITING}
                    onCancel={() => setOpen(false)}
                    {...(showsCommands(view, props.pcOs) ? { extra: <LinuxCommands /> } : {})}
                />
            )}
        </>
    );
}

/* the popup's own lines, said before it asks (SETTINGS-423) */
function goesOf(view: UninstallView, folder: string, keepData: boolean): string {
    const parts = [
        `GameSlate's folder (${folder})`,
        'the tray icon',
        'the Start menu entry and the desktop icon',
        "its entry in Windows' Apps list",
        ...(view.certificates ? ["GameSlate's certificates"] : []),
        ...(keepData
            ? []
            : [
                  `your notes and pins, map builds, settings and logs (in ${view.dataFolders.join(', ')})`,
              ]),
    ];
    const warning = keepData
        ? ''
        : ' Another copy of GameSlate on this account uses the same data.';
    return `${parts.join(', ')}. Once it has stopped, this browser's settings and AI key are cleared too.${warning}`;
}

function staysOf(view: UninstallView, keepData: boolean): string {
    const folders = view.dataFolders.join(', ');
    const certificates = view.certificates
        ? " GameSlate's certificate goes either way, so each phone sets up again next time."
        : '';
    const firewall = 'The firewall rule Windows made for GameSlate, if it asked.';
    const moved =
        view.movedFolders.length === 0
            ? ''
            : ` Data an environment setting keeps elsewhere (${view.movedFolders.join(', ')}).`;
    return keepData
        ? `Your GameSlate data (map builds, notes and pins, settings and logs, in ${folders}), kept for next time. Another copy of GameSlate on this account uses the same data.${certificates}`
        : `Your games and saves.${moved} ${firewall}${certificates}`;
}

function InstalledUninstall(props: { view: UninstallView; folder: string; api: UninstallApi }) {
    const { view, api } = props;
    const [open, setOpen] = useState(false);
    const [keepData, setKeepData] = useState(true);
    const [phase, setPhase] = useState<Phase>(
        view.started ? { kind: 'already' } : { kind: 'idle' },
    );
    const send = useSend(api, keepData, setPhase);
    usePolling(phase, setPhase, api);
    useEffect(() => {
        if (phase.kind === 'stopped') api.clearStorage();
    }, [phase.kind, api]);
    const close = () => setOpen(false);
    /* a start the PC refused gives the popup back, its reason in it (SETTINGS-425) */
    const asking = open && (phase.kind === 'idle' || phase.kind === 'refused');
    return (
        <>
            <DangerRow title={ROW_TITLE} onOpen={() => setOpen(true)} />
            {open && phase.kind === 'already' && (
                <SettingsPopup kind="notice" title={ROW_TITLE} says={ALREADY} onCancel={close} />
            )}
            {asking && (
                <SettingsPopup
                    title="Uninstall GameSlate from this computer?"
                    goes={goesOf(view, props.folder, keepData)}
                    stays={staysOf(view, keepData)}
                    confirm="Uninstall"
                    kind="danger"
                    onCancel={close}
                    onConfirm={send}
                    extra={
                        <div className="uninstall-section">
                            <OptionToggle
                                label="Keep my GameSlate data"
                                checked={keepData}
                                onToggle={() => setKeepData(!keepData)}
                            />
                            {phase.kind === 'refused' && (
                                <p className="settings-plate update-warning" role="alert">
                                    {phase.text}
                                </p>
                            )}
                            <Leftovers view={view} />
                        </div>
                    }
                />
            )}
            <Cover phase={phase} certificates={view.certificates} />
        </>
    );
}

/* the POST: a lost answer is unknown, so the PC is asked whether it started before the page
 * says anything (fail loud: never "nothing was uninstalled" on a guess) */
function useSend(api: UninstallApi, keepData: boolean, setPhase: (p: Phase) => void) {
    return useCallback(() => {
        setPhase({ kind: 'sending', keepData });
        const stopping = () =>
            setPhase({ kind: 'stopping', keepData, since: api.now(), silent: 0 });
        api.post(keepData).then(
            answer => {
                if (answer.kind === 'started') stopping();
                else if (answer.kind === 'failed')
                    setPhase({ kind: 'refused', text: FAILURE_WORDS[answer.reason] });
                else setPhase({ kind: 'refused', text: `The PC refused: ${answer.error}.` });
            },
            (e: unknown) => {
                console.warn('[uninstall]', e);
                void api.started().then(started => {
                    if (started === false) setPhase({ kind: 'refused', text: LOST_NOT_STARTED });
                    else stopping();
                });
            },
        );
    }, [api, keepData, setPhase]);
}

/* while stopping, ask the PC every POLL_MS: two silent asks in a row are a stop; an answer
 * STILL_RUNNING_AFTER_MS after the start means the uninstall didn't stop it */
function usePolling(phase: Phase, setPhase: (p: Phase) => void, api: UninstallApi): void {
    useEffect(() => {
        if (phase.kind !== 'stopping') return;
        let cancelled = false;
        const timer = setTimeout(() => {
            void api.ping().then(answered => {
                if (cancelled) return;
                const silent = answered ? 0 : phase.silent + 1;
                if (silent >= SILENT_ASKS) setPhase({ kind: 'stopped', keepData: phase.keepData });
                else if (answered && api.now() - phase.since >= STILL_RUNNING_AFTER_MS)
                    setPhase({ kind: 'still-running' });
                else setPhase({ ...phase, silent });
            });
        }, POLL_MS);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [phase, setPhase, api]);
}

/* what the popup's own lines don't carry: undoing the zip's set-up, the firewall rule, and data
 * an environment setting keeps elsewhere */
function Leftovers(props: { view: UninstallView }) {
    return (
        <div className="settings-plate">
            <p>
                If you used the zip's Setup-GameSlate.cmd before, run Setup-GameSlate.cmd -Undo in
                that folder first: it takes back its firewall rules and its RetroArch change.
            </p>
            <p>
                If Windows asked about GameSlate and the network, it made a firewall rule for it,
                whichever you chose. To remove it, with administrator rights: Windows Security →
                Firewall &amp; network protection → Advanced settings → Inbound Rules → GameSlate →
                Delete.
            </p>
            {props.view.movedFolders.map(dir => (
                <p key={dir}>An environment setting keeps data in {dir}: it isn't removed.</p>
            ))}
        </div>
    );
}

/* the screens from the tap on, over the whole page (UNINSTALL-04, 08): in the body itself, so
 * no card or scroller around Settings can clip it, and nothing under it (the card's own header
 * included) can be tapped while the uninstall runs */
function Cover(props: { phase: Phase; certificates: boolean }) {
    const { phase } = props;
    if (
        phase.kind !== 'sending' &&
        phase.kind !== 'stopping' &&
        phase.kind !== 'stopped' &&
        phase.kind !== 'still-running'
    )
        return null;
    return createPortal(
        <CoverScreen>
            {phase.kind === 'sending' && <p>Uninstalling GameSlate: it is starting.</p>}
            {phase.kind === 'stopping' && <p>Uninstalling GameSlate: it is stopping.</p>}
            {phase.kind === 'stopped' && (
                <Stopped keepData={phase.keepData} certificates={props.certificates} />
            )}
            {phase.kind === 'still-running' && (
                <p className="update-warning">
                    GameSlate is still running: the uninstall didn't stop it. Quit GameSlate from
                    its tray icon, then uninstall it from {APPS_LIST}.
                </p>
            )}
        </CoverScreen>,
        document.body,
    );
}

/* the PC's own browser has a keyboard: while the cover is up, everything else in the body is
 * inert (no key, click or screen reader reaches it) and the cover holds the focus; a start the
 * PC refused takes the cover away and gives the page back */
function CoverScreen(props: { children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const cover = ref.current;
        guard(cover !== null, 'the uninstall cover has no element');
        const under = [...document.body.children].filter(
            el => el !== cover && !el.hasAttribute('inert'),
        );
        for (const el of under) el.setAttribute('inert', '');
        cover.focus();
        return () => {
            for (const el of under) el.removeAttribute('inert');
        };
    }, []);
    return (
        <div
            ref={ref}
            className="uninstall-cover"
            role="alertdialog"
            aria-modal="true"
            aria-label="Uninstalling GameSlate"
            tabIndex={-1}
        >
            <div className="settings-plate" role="status">
                {props.children}
            </div>
        </div>
    );
}

function Stopped(props: { keepData: boolean; certificates: boolean }) {
    return (
        <>
            <p>
                GameSlate has stopped, and its uninstaller is removing it. You can close this tab.
                If GameSlate is still in Windows' Apps list in a minute, uninstall it there.
            </p>
            <p>
                {props.keepData
                    ? 'Your GameSlate data is kept: installing GameSlate again picks it up.'
                    : 'Your GameSlate data is deleted with it.'}
            </p>
            <p>
                This page's settings and AI key are cleared from this browser. If you also opened
                GameSlate at another address on this PC (127.0.0.1 rather than localhost), clear
                that one's site data in the browser too.
            </p>
            {props.certificates && (
                <>
                    <p>
                        On each iPhone or iPad you set up, remove the GameSlate profile: Settings →
                        General → VPN &amp; Device Management → GameSlate → Remove.
                    </p>
                    <p>
                        On this PC and any computer or Android device where you installed
                        GameSlate's certificate, remove it from its trusted certificates.
                    </p>
                </>
            )}
        </>
    );
}
